// 상품 페이지에서 복사한 사이즈표 텍스트를 해석한다.
// 지원 형태
//  1) 사이즈가 행:   사이즈 총장 어깨너비 가슴단면 소매길이 / S 68 47 55 58 / M 70 ...
//  2) 사이즈가 열:   구분 S M L / 총장 68 70 72 / 어깨너비 47 48 49 ...
// 셀이 탭, 공백, 줄바꿈, | 어느 것으로 나뉘어 있어도 된다.

import { MEASURES } from './measures.js';

const ALIASES = Object.entries(MEASURES)
  .flatMap(([key, m]) => m.aliases.map((alias) => ({ alias, key })))
  .sort((a, b) => b.alias.length - a.alias.length);

const IGNORABLE = /^(cm|mm|\(cm\)|단위|단위:cm|단위:mm|사이즈|size|구분|실측|실측사이즈|치수|-+|:)$/i;
const NUMBER = /^-?\d+(?:\.\d+)?$/;
const MISSING = /^(-|–|—|x|n\/a)$/i;

function normalize(text) {
  return text
    .replace(/\r/g, '')
    .replace(/(가슴|허리|엉덩이|허벅지|밑단|소매부리|소매|어깨|힙|팔|신발|발볼|발|굽|솔)\s+(단면|둘레|너비|길이|기장|높이|통|폭)/g, '$1$2')
    .replace(/총\s+(장|기장|길이)/g, '총$1')
    .replace(/밑위\s+길이/g, '밑위길이')
    .replace(/(\d)\s*(cm|mm)\b/gi, '$1')
    .replace(/\(\s*(cm|mm)\s*\)/gi, ' ');
}

function tokenize(text) {
  return normalize(text).split(/[\s|]+/).map((t) => t.trim()).filter(Boolean);
}

/** 토큰이 측정 항목 이름이면 { key, circumference } 반환 */
function matchMeasure(token) {
  const t = token.replace(/[()[\]:]/g, '');
  for (const { alias, key } of ALIASES) {
    const ok = alias.length === 1 ? t === alias : t === alias || t.startsWith(alias);
    if (ok) return { key, circumference: t.includes('둘레') };
  }
  return null;
}

const isNum = (t) => NUMBER.test(t);
const isValue = (t) => isNum(t) || MISSING.test(t);
const toValue = (t) => (isNum(t) ? Number(t) : null);

/** 사이즈가 행인 표: 헤더(측정 이름들) 뒤에 [사이즈, 값...] 묶음이 반복 */
function parseRows(tokens) {
  for (let i = 0; i < tokens.length; i++) {
    if (!matchMeasure(tokens[i])) continue;
    // 연속된 헤더 수집 (무시 가능한 토큰은 건너뜀)
    const header = [];
    let j = i;
    for (; j < tokens.length; j++) {
      const m = matchMeasure(tokens[j]);
      if (m) header.push(m);
      else if (!IGNORABLE.test(tokens[j])) break;
    }
    if (header.length < 2) continue;

    const rows = [];
    const k = header.length;
    while (j + k < tokens.length) {
      const label = tokens[j];
      const vals = tokens.slice(j + 1, j + 1 + k);
      if (matchMeasure(label) || vals.length < k || !vals.every(isValue)) break;
      rows.push({ size: label, raw: vals.map(toValue) });
      j += 1 + k;
    }
    if (rows.length) return build(header, rows, 'rows');
  }
  return null;
}

/** 사이즈가 열인 표: [사이즈 라벨들] 측정이름 값... 측정이름 값... */
function parseColumns(tokens) {
  for (let i = 0; i < tokens.length; i++) {
    if (!matchMeasure(tokens[i]) || !isValue(tokens[i + 1] ?? '')) continue;
    let n = 0;
    while (isValue(tokens[i + 1 + n] ?? '')) n++;

    // 첫 측정 이름 앞의 n개 토큰이 사이즈 라벨
    const labels = [];
    for (let p = i - 1; p >= 0 && labels.length < n; p--) {
      if (!IGNORABLE.test(tokens[p])) labels.unshift(tokens[p]);
    }
    if (labels.length < n || labels.some(matchMeasure)) continue;

    const header = [];
    const columns = [];
    let j = i;
    while (j < tokens.length) {
      const m = matchMeasure(tokens[j]);
      const vals = tokens.slice(j + 1, j + 1 + n);
      if (!m || vals.length < n || !vals.every(isValue)) break;
      header.push(m);
      columns.push(vals.map(toValue));
      j += 1 + n;
    }
    if (header.length < 2) continue;
    const rows = labels.map((size, r) => ({ size, raw: columns.map((c) => c[r]) }));
    return build(header, rows, 'columns');
  }
  return null;
}

function build(header, rows, orientation) {
  const keys = [];
  const halved = [];
  header.forEach((h) => {
    if (!keys.includes(h.key)) keys.push(h.key);
    if (h.circumference && !halved.includes(h.key)) halved.push(h.key);
  });
  const out = rows.map(({ size, raw }) => {
    const values = {};
    header.forEach((h, idx) => {
      if (values[h.key] != null || raw[idx] == null) return;
      values[h.key] = h.circumference ? Math.round((raw[idx] / 2) * 10) / 10 : raw[idx];
    });
    return { size, values };
  });
  return { keys, rows: out, orientation, halved };
}

/**
 * @returns {{keys:string[], rows:{size:string, values:Object}[], orientation:string, halved:string[]} | null}
 */
export function parseSizeTable(text) {
  if (!text?.trim()) return null;
  const tokens = tokenize(text);
  const a = parseRows(tokens);
  const b = parseColumns(tokens);
  // 둘 다 되면 칸을 더 많이 채운 쪽
  const score = (r) => (r ? r.rows.length * r.keys.length : 0);
  const best = score(a) >= score(b) ? a : b;
  return score(best) ? best : null;
}
