// 서버(Cloudflare Worker → Claude) 호출: 캡처로 사이즈표 읽기, 품번으로 상품 조회.
// 서버 주소를 바꾸면 index.html CSP의 connect-src도 함께 바꿀 것.

import { toSizeTable } from './records.js';
import { resizeToJpeg } from './images.js';
import { CATEGORIES, groupOf } from './measures.js';

const SERVER = 'https://closet-lookup.closet-lookup.workers.dev';
export const EXTRACT_URL = `${SERVER}/extract`;
export const IDENTIFY_URL = `${SERVER}/identify`;
export const MAX_CAPTURES = 3;
const MAX_EDGE = 1568; // Claude가 이미지를 줄이지 않고 읽는 최대 크기
const TOKEN_KEY = 'closet.accessToken';

// 접근 비밀번호는 이 기기 브라우저에만 저장한다.
export function getAccessToken() {
  try { return localStorage.getItem(TOKEN_KEY) ?? ''; } catch { return ''; }
}
export function setAccessToken(token) {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
  } catch { /* 저장소가 제한된 브라우저 */ }
}

async function post(url, body, timeoutMs) {
  const token = getAccessToken();
  if (!token) throw new Error('설정에서 접근 비밀번호를 먼저 입력하세요.');
  let res;
  try {
    res = await fetch(url, {
      method: 'POST',
      signal: AbortSignal.timeout(timeoutMs),
      redirect: 'error',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify(body),
    });
  } catch (err) {
    if (err.name === 'TimeoutError') throw new Error('서버 응답이 늦어졌어요. 잠시 후 다시 시도하세요.');
    throw new Error('서버에 연결하지 못했어요. 인터넷 연결을 확인하세요.');
  }
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error(typeof data?.message === 'string' ? data.message.slice(0, 200) : `서버 오류 (${res.status})`);
  return data;
}

/**
 * 캡처 1~3장(한 사이즈표를 나눠 찍은 것)을 읽는다.
 * @returns {Promise<{table: object, colors: string[], reason: string}>} 표를 못 읽으면 Error
 */
export async function extractSizeTable(files, category) {
  const list = [...files].slice(0, MAX_CAPTURES);
  if (!list.length) throw new Error('캡처를 골라 주세요.');
  const images = [];
  for (const file of list) {
    const jpeg = await resizeToJpeg(file, MAX_EDGE, 0.9);
    images.push({ image: jpeg.slice(jpeg.indexOf(',') + 1), mediaType: 'image/jpeg' });
  }
  const data = await post(EXTRACT_URL, { images, group: groupOf(category) }, 95000);
  if (!data?.found) throw new Error(typeof data?.reason === 'string' && data.reason ? data.reason.slice(0, 300) : '사이즈표를 찾지 못했어요.');

  const table = toSizeTable(data);
  if (!table) throw new Error('읽은 사이즈표 형식이 올바르지 않아요.');
  const colors = Array.isArray(data.colors) ? data.colors.filter((c) => typeof c === 'string' && c.length <= 40).slice(0, 30) : [];
  return { table, colors, reason: typeof data.reason === 'string' ? data.reason.slice(0, 300) : '' };
}

/**
 * 브랜드 + 품번으로 상품명과 분류를 찾는다.
 * @returns {Promise<{name: string, category: string, url: string, reason: string}>} 못 찾으면 Error
 */
export async function identifyProduct(brand, code) {
  const data = await post(IDENTIFY_URL, { brand, code }, 95000);
  const reason = typeof data?.reason === 'string' ? data.reason.slice(0, 300) : '';
  const name = typeof data?.productName === 'string' ? data.productName.trim().slice(0, 200) : '';
  if (!data?.found || !name) throw new Error(reason || '상품을 찾지 못했어요. 상품명을 직접 입력하세요.');
  const category = typeof data.category === 'string' && Object.hasOwn(CATEGORIES, data.category) && !CATEGORIES[data.category].legacy
    ? data.category : 'etc';
  return { name, category, url: typeof data.productUrl === 'string' ? data.productUrl : '', reason };
}
