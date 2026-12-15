// 옷장 앱용 사이즈표 읽기 서버 (Cloudflare Worker)
// POST /extract { image: base64, mediaType }  →  Claude가 캡처 이미지에서 실측 사이즈표를 읽어 돌려준다.
//
// 비밀 값 (wrangler secret put): ANTHROPIC_API_KEY, ACCESS_TOKEN
// 바인딩: LOOKUP_KV (하루 사용 횟수)

import Anthropic from '@anthropic-ai/sdk';

const MODEL = 'claude-opus-5-5';
const MEASURE_KEYS = ['length', 'shoulder', 'chest', 'sleeve', 'armhole', 'sleeveW', 'waist', 'hip', 'thigh', 'rise', 'hem'];
const MEDIA_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const MAX_IMAGE_BASE64 = 5 * 1024 * 1024; // 앱이 줄여서 보내므로 보통 1 MB 이하

const RESULT_SCHEMA = {
  type: 'object',
  properties: {
    found: { type: 'boolean' },
    reason: { type: 'string' },
    colors: { type: 'array', items: { type: 'string' } },
    rows: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          size: { type: 'string' },
          measurements: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                key: { type: 'string', enum: MEASURE_KEYS },
                value: { type: 'number' },
              },
              required: ['key', 'value'],
              additionalProperties: false,
            },
          },
        },
        required: ['size', 'measurements'],
        additionalProperties: false,
      },
    },
  },
  required: ['found', 'reason', 'colors', 'rows'],
  additionalProperties: false,
};

const SYSTEM = `You read garment size charts from screenshots of Korean shopping pages for a personal wardrobe app.

Extract the garment's measured size chart (실측 사이즈, in cm) for every size shown.
Measurement keys:
length=총장/기장, shoulder=어깨너비, chest=가슴단면, sleeve=소매길이/화장, armhole=암홀, sleeveW=소매단면,
waist=허리단면, hip=엉덩이단면, thigh=허벅지단면, rise=밑위, hem=밑단단면.
If the chart gives a circumference (둘레) for chest, waist or hip, divide it by 2.

Rules:
- Copy numbers exactly as shown. Never estimate or fill gaps; leave out a measurement the chart does not list.
- Ignore body-size recommendations (키, 몸무게, 추천 사이즈) and model fitting info.
- Include color option names only if they are visible in the image.
- If the image has no garment size chart, or it is unreadable, set found=false, rows=[] and explain why in reason.
- Write reason in Korean.`;

export default {
  async fetch(request, env) {
    const cors = corsHeaders(request, env);
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });

    const url = new URL(request.url);
    if (url.pathname !== '/extract' || request.method !== 'POST') return json({ error: 'not_found' }, 404, cors);
    if (!cors['Access-Control-Allow-Origin'] && request.headers.get('Origin')) return json({ error: 'origin' }, 403, cors);
    if (!env.ACCESS_TOKEN || !timingSafeEqual(request.headers.get('Authorization') ?? '', `Bearer ${env.ACCESS_TOKEN}`)) {
      return json({ error: 'unauthorized', message: '접근 비밀번호가 맞지 않아요. 설정에서 확인해 주세요.' }, 401, cors);
    }

    let body;
    try {
      body = await request.json();
    } catch {
      return json({ error: 'bad_request', message: '요청 형식이 잘못됐어요.' }, 400, cors);
    }
    const mediaType = String(body.mediaType ?? '');
    const image = String(body.image ?? '');
    if (!MEDIA_TYPES.includes(mediaType) || !image || image.length > MAX_IMAGE_BASE64 || !/^[A-Za-z0-9+/]+={0,2}$/.test(image)) {
      return json({ error: 'bad_image', message: '이미지를 읽을 수 없어요. JPG, PNG 캡처를 올려 주세요.' }, 400, cors);
    }

    // 하루 사용 한도 (한국 시간 기준 날짜)
    const day = new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10);
    const countKey = `count:${day}`;
    const used = Number(await env.LOOKUP_KV.get(countKey)) || 0;
    const limit = Number(env.DAILY_LIMIT) || 20;
    if (used >= limit) return json({ error: 'daily_limit', message: `오늘 사용 한도(${limit}회)를 다 썼어요.` }, 429, cors);
    await env.LOOKUP_KV.put(countKey, String(used + 1), { expirationTtl: 60 * 60 * 48 });

    try {
      return json(await extract(env, image, mediaType), 200, cors);
    } catch (err) {
      console.error('extract failed', { status: err?.status, requestId: err?.requestID, error: err?.error, message: String(err?.message ?? err) });
      const message = err instanceof Anthropic.APIError ? `Claude API 오류 (${err.status ?? '연결'})` : '사이즈표를 읽는 중 오류가 났어요.';
      return json({ error: 'extract_failed', message }, 502, cors);
    }
  },
};

async function extract(env, image, mediaType) {
  const client = new Anthropic({ apiKey: (env.ANTHROPIC_API_KEY ?? '').trim() });
  const message = await client.beta.messages.create({
    model: MODEL,
    max_tokens: 8000,
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    system: SYSTEM,
    output_config: { effort: 'low', format: { type: 'json_schema', schema: RESULT_SCHEMA } },
    messages: [{
      role: 'user',
      content: [
        { type: 'image', source: { type: 'base64', media_type: mediaType, data: image } },
        { type: 'text', text: '이 캡처에서 실측 사이즈표를 읽어 주세요.' },
      ],
    }],
  });
  console.log('usage', JSON.stringify({ model: message.model, stop: message.stop_reason, usage: message.usage }));

  if (message.stop_reason === 'refusal') return notFound('Claude가 이 이미지를 처리하지 않았어요.');
  if (message.stop_reason === 'max_tokens') return notFound('사이즈표가 너무 커서 다 읽지 못했어요.');
  const text = message.content.filter((b) => b.type === 'text').map((b) => b.text).join('');
  try {
    return sanitize(JSON.parse(text));
  } catch {
    return notFound('읽은 결과를 해석하지 못했어요.');
  }
}

/** 모델 출력을 그대로 믿지 않고 앱이 쓸 형태로 검증한다. */
function sanitize(data) {
  const str = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
  const keys = [];
  const seen = new Set();
  const rows = (Array.isArray(data.rows) ? data.rows : []).slice(0, 30).map((r) => {
    const values = {};
    for (const m of Array.isArray(r?.measurements) ? r.measurements : []) {
      if (MEASURE_KEYS.includes(m?.key) && Number.isFinite(m.value) && m.value > 0 && m.value < 300) {
        values[m.key] = Math.round(m.value * 10) / 10;
        if (!keys.includes(m.key)) keys.push(m.key);
      }
    }
    return { size: str(r?.size, 20), values };
  }).filter((r) => r.size && Object.keys(r.values).length && !seen.has(r.size) && seen.add(r.size));

  const found = data.found === true && rows.length > 0;
  return {
    found,
    reason: str(data.reason, 300),
    colors: (Array.isArray(data.colors) ? data.colors : []).map((c) => str(c, 40)).filter(Boolean).slice(0, 30),
    keys: MEASURE_KEYS.filter((k) => keys.includes(k)),
    rows: found ? rows : [],
  };
}

const notFound = (reason) => ({ found: false, reason, colors: [], keys: [], rows: [] });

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
  return new Response(JSON.stringify(data), { status, headers: { ...headers, 'Content-Type': 'application/json; charset=utf-8' } });
}

function timingSafeEqual(a, b) {
  const x = new TextEncoder().encode(a);
  const y = new TextEncoder().encode(b);
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0;
}
