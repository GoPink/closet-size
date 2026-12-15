// 사이즈표 캡처를 서버(Cloudflare Worker → Claude)로 보내 실측 수치를 읽어 온다.
// 서버 주소를 바꾸면 index.html CSP의 connect-src도 함께 바꿀 것.

import { toSizeTable } from './records.js';

export const EXTRACT_URL = 'https://closet-lookup.closet-lookup.workers.dev/extract';
const TOKEN_KEY = 'closet.accessToken';
const MAX_EDGE = 1568; // Claude가 이미지를 줄이지 않고 읽는 최대 크기

export const getAccessToken = () => localStorage.getItem(TOKEN_KEY) ?? '';
export function setAccessToken(token) {
  if (token) localStorage.setItem(TOKEN_KEY, token);
  else localStorage.removeItem(TOKEN_KEY);
}

function toJpegBase64(file) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, MAX_EDGE / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * scale);
      c.height = Math.round(img.height * scale);
      const ctx = c.getContext('2d');
      ctx.fillStyle = '#fff'; // 투명 PNG의 배경을 흰색으로
      ctx.fillRect(0, 0, c.width, c.height);
      ctx.drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(img.src);
      resolve(c.toDataURL('image/jpeg', 0.9).split(',')[1]);
    };
    img.onerror = () => {
      URL.revokeObjectURL(img.src);
      reject(new Error('이미지를 열지 못했어요.'));
    };
    img.src = URL.createObjectURL(file);
  });
}

/**
 * @returns {Promise<{table: object, colors: string[], reason: string}>} 표를 못 읽으면 Error
 */
export async function extractSizeTable(file) {
  const token = getAccessToken();
  if (!token) throw new Error('설정에서 접근 비밀번호를 먼저 입력하세요.');

  const image = await toJpegBase64(file);
  let res;
  try {
    res = await fetch(EXTRACT_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ image, mediaType: 'image/jpeg' }),
    });
  } catch {
    throw new Error('서버에 연결하지 못했어요. 인터넷 연결을 확인하세요.');
  }
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error(typeof data?.message === 'string' ? data.message.slice(0, 200) : `서버 오류 (${res.status})`);
  if (!data?.found) throw new Error(typeof data?.reason === 'string' && data.reason ? data.reason.slice(0, 300) : '사이즈표를 찾지 못했어요.');

  const table = toSizeTable(data);
  if (!table) throw new Error('읽은 사이즈표 형식이 올바르지 않아요.');
  const colors = Array.isArray(data.colors) ? data.colors.filter((c) => typeof c === 'string' && c.length <= 40).slice(0, 30) : [];
  return { table, colors, reason: typeof data.reason === 'string' ? data.reason.slice(0, 300) : '' };
}
