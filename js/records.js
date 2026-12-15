import { CATEGORIES, FIT, MEASURES } from './measures.js';

export const MAX_BACKUP_BYTES = 25 * 1024 * 1024;

const ITEM_ID = /^[a-z0-9_-]{1,80}$/i;
const JPEG_DATA = /^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/;

export const safeItemId = (id) => typeof id === 'string' && ITEM_ID.test(id) ? id : '';
export const safeFit = (fit) => typeof fit === 'string' && Object.hasOwn(FIT, fit) ? fit : '';
export const safePhoto = (photo) => typeof photo === 'string' && photo.length <= 2 * 1024 * 1024 && JPEG_DATA.test(photo) ? photo : '';

export function safeProductUrl(value) {
  if (typeof value !== 'string' || value.length > 2048) return null;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password && url.href.length <= 2048 ? url : null;
  } catch {
    return null;
  }
}

export function parseBackup(text) {
  const data = JSON.parse(text);
  const items = Array.isArray(data) ? data : data?.app === 'closet' && data.version === 1 ? data.items : null;
  if (!Array.isArray(items) || items.length > 2000) throw new Error('옷장 백업 형식이 아니거나 2,000벌을 초과했습니다.');

  const ids = new Set();
  return items.map((value, index) => {
    if (!isRecord(value)) throw invalidItem(index);
    const { id, category, fit, photo, url, measurements, sizeTable, price, createdAt, updatedAt } = value;
    if (!safeItemId(id) || ids.has(id) || typeof category !== 'string' || !Object.hasOwn(CATEGORIES, category) ||
        (fit != null && fit !== '' && !safeFit(fit)) || (photo != null && photo !== '' && !safePhoto(photo)) ||
        (url != null && url !== '' && !safeProductUrl(url)) || (price != null && !Number.isFinite(price)) ||
        (createdAt != null && !Number.isFinite(createdAt)) || (updatedAt != null && !Number.isFinite(updatedAt))) {
      throw invalidItem(index);
    }

    const item = { id, category, fit: safeFit(fit) || null, photo: safePhoto(photo) || null, url: url || '',
      price: price ?? null, createdAt: createdAt ?? Date.now(), updatedAt: updatedAt ?? createdAt ?? Date.now(),
      measurements: readMeasurements(measurements ?? {}, index), sizeTable: readSizeTable(sizeTable, index) };
    for (const field of ['brand', 'code', 'size', 'name', 'color', 'purchasedAt', 'memo']) {
      const fieldValue = value[field] ?? '';
      if (typeof fieldValue !== 'string' || fieldValue.length > (field === 'memo' ? 10000 : 2048)) throw invalidItem(index);
      item[field] = fieldValue;
    }
    ids.add(id);
    return item;
  });
}

const isRecord = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const invalidItem = (index) => new Error(`백업의 ${index + 1}번째 옷에 잘못된 값이 있습니다.`);
const isMeasureKey = (key) => typeof key === 'string' && Object.hasOwn(MEASURES, key);

function readMeasurements(values, index) {
  if (!isRecord(values)) throw invalidItem(index);
  const pairs = Object.entries(values);
  if (pairs.some(([key, value]) => !isMeasureKey(key) || (value !== null && !Number.isFinite(value)))) throw invalidItem(index);
  return Object.fromEntries(pairs);
}

function readSizeTable(table, index) {
  if (table == null) return null;
  if (!isRecord(table)) throw invalidItem(index);
  const { keys, rows, halved = [], orientation } = table;
  if (!Array.isArray(keys) || keys.length > Object.keys(MEASURES).length || !keys.every(isMeasureKey) ||
      !Array.isArray(halved) || halved.length > keys.length || !halved.every((key) => keys.includes(key)) ||
      !Array.isArray(rows) || rows.length > 200 || (orientation != null && !['rows', 'columns', 'image'].includes(orientation))) {
    throw invalidItem(index);
  }
  return { keys, halved, orientation, rows: rows.map((row) => {
    if (!isRecord(row) || typeof row.size !== 'string' || row.size.length > 2048) throw invalidItem(index);
    return { size: row.size, values: readMeasurements(row.values, index) };
  }) };
}

/** 캡처 읽기 서버의 응답을 앱의 사이즈표 형식으로 검증한다. 형식이 틀리면 null. */
export function toSizeTable(data) {
  try {
    if (!isRecord(data) || !Array.isArray(data.rows) || data.rows.length === 0 || data.rows.length > 30) return null;
    return readSizeTable({ keys: data.keys, rows: data.rows, halved: [], orientation: 'image' }, 0);
  } catch {
    return null;
  }
}
