import { extract, identify } from './claude.js';
import { ImageRequestError, readImageRequest, readJsonRequest } from './image-request.js';

export { DailyQuota } from './quota.js';

export default {
  async fetch(request, env) {
    const cors = corsHeaders(request, env);
    const { pathname } = new URL(request.url);
    if (!ROUTES[pathname] || !['POST', 'OPTIONS'].includes(request.method)) return json({ error: 'not_found' }, 404, cors);
    const route = ROUTES[pathname];
    if (request.headers.has('Origin') && !cors['Access-Control-Allow-Origin']) return json({ error: 'origin' }, 403, cors);
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    if (!env.ACCESS_TOKEN || !timingSafeEqual(request.headers.get('Authorization') ?? '', `Bearer ${env.ACCESS_TOKEN}`)) {
      return json({ error: 'unauthorized', message: '접근 비밀번호가 맞지 않아요. 설정에서 확인해 주세요.' }, 401, cors);
    }

    let input;
    try {
      input = await route.read(request);
    } catch (err) {
      if (!(err instanceof ImageRequestError)) throw err;
      return json({ error: err.code, message: err.message }, err.status, cors);
    }

    const limit = Number(env[route.limitVar] ?? 20);
    try {
      if (!Number.isSafeInteger(limit) || limit < 0 || !env.ANTHROPIC_API_KEY?.trim()) throw new Error('Invalid configuration');
      const reservation = await env.DAILY_QUOTA.getByName(route.quota).reserve(limit);
      if (!reservation.allowed) {
        return json({ error: 'daily_limit', message: `오늘 사용 한도(${limit}회)를 다 썼어요.` }, 429,
          { ...cors, 'Retry-After': String(reservation.retryAfter) });
      }
    } catch {
      console.error('quota or configuration unavailable');
      return json({ error: 'unavailable', message: '지금은 서버를 쓸 수 없어요. 잠시 후 다시 시도하세요.' }, 503, cors);
    }

    try {
      return json(await route.run(env, input), 200, cors);
    } catch (err) {
      console.error(`${route.quota} failed`, { status: err?.status, requestId: err?.requestID });
      return json({ error: `${route.quota}_failed`, message: route.failMessage }, 502, cors);
    }
  },
};

const ROUTES = {
  '/extract': {
    quota: 'extract',
    limitVar: 'DAILY_LIMIT',
    read: readImageRequest,
    run: (env, { images, group }) => extract(env, images, group),
    failMessage: '사이즈표를 읽는 중 오류가 났어요.',
  },
  '/identify': {
    quota: 'identify',
    limitVar: 'IDENTIFY_LIMIT',
    read: readIdentifyRequest,
    run: (env, { brand, code }) => identify(env, brand, code),
    failMessage: '상품을 찾는 중 오류가 났어요.',
  },
};

// 품번: 영문, 숫자, 하이픈, 공백만. 브랜드: 짧은 텍스트.
const CODE = /^[A-Za-z0-9][A-Za-z0-9 \-_]{2,39}$/;
async function readIdentifyRequest(request) {
  const body = await readJsonRequest(request, 2048);
  const brand = typeof body.brand === 'string' ? body.brand.trim() : '';
  const code = typeof body.code === 'string' ? body.code.trim() : '';
  if (!brand || brand.length > 40 || /[\u0000-\u001f<>]/.test(brand) || !CODE.test(code)) {
    throw new ImageRequestError(400, 'bad_request', '브랜드와 품번(영문·숫자)을 확인해 주세요.');
  }
  return { brand, code };
}

function corsHeaders(request, env) {
  const origin = request.headers.get('Origin') ?? '';
  const allowed = String(env.ALLOWED_ORIGINS ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  const headers = { 'Vary': 'Origin' };
  if (allowed.includes(origin)) {
    headers['Access-Control-Allow-Origin'] = origin;
    headers['Access-Control-Allow-Methods'] = 'POST, OPTIONS';
    headers['Access-Control-Allow-Headers'] = 'Authorization, Content-Type';
    headers['Access-Control-Max-Age'] = '86400';
  }
  return headers;
}

function json(data, status, headers) {
  return new Response(JSON.stringify(data), { status, headers: { ...headers, 'Cache-Control': 'no-store', 'Content-Type': 'application/json; charset=utf-8' } });
}

function timingSafeEqual(a, b) {
  const x = new TextEncoder().encode(a);
  const y = new TextEncoder().encode(b);
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0;
}
