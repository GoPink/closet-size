import Anthropic from '@anthropic-ai/sdk';

const MODEL = 'claude-opus-5-5';
const MEASURE_KEYS = ['length', 'shoulder', 'chest', 'sleeve', 'hem', 'cuff', 'armhole', 'sleeveW', 'waist', 'hip', 'thigh', 'rise',
  'shoeLength', 'shoeWidth', 'footLength', 'heel'];
// 앱 js/measures.js의 CATEGORIES 중 새 분류 (예전 분류는 빼고)
const CATEGORY_KEYS = ['tee_long', 'tee_short', 'knit', 'shirt', 'cardigan', 'coat', 'slacks', 'jeans', 'sneakers', 'dress_shoes', 'etc'];
const GROUP_HINT = {
  top: '상의류입니다. 주로 총장, 어깨너비, 가슴단면, 소매길이, 밑단단면, 소매부리단면, 암홀이 있습니다.',
  pants: '바지류입니다. 주로 총장, 허리단면, 엉덩이단면, 허벅지단면, 밑위, 밑단단면이 있습니다.',
  shoes: '신발입니다. 주로 신발길이, 신발너비(발볼), 발길이, 굽/솔높이가 있습니다.',
  etc: '',
};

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

Extract the item's measured size chart (실측 사이즈) for every size shown.
Several screenshots may be given: they are parts of one page or one chart (cut because the chart is wide or long).
Merge them into one chart: join columns and rows that belong to the same size, and do not repeat a size.
Measurement keys (unit cm unless noted):
length=총장/기장, shoulder=어깨너비, chest=가슴단면, sleeve=소매길이/화장, hem=밑단단면, cuff=소매부리단면,
armhole=암홀, sleeveW=소매단면/소매통, waist=허리단면, hip=엉덩이단면, thigh=허벅지단면, rise=밑위,
shoeLength=신발 길이 (mm), shoeWidth=신발 너비/발볼 (mm), footLength=발길이 (mm), heel=굽/솔/밑창 높이 (cm).
If the chart gives a circumference (둘레) for chest, waist, hip, thigh or hem, divide it by 2.
Convert to the unit above when the chart uses another unit (for example shoe length in cm → mm).

Rules:
- Copy numbers exactly as shown. Never estimate or fill gaps; leave out a measurement the chart does not list.
- Ignore body-size recommendations (키, 몸무게, 추천 사이즈) and model fitting info.
- Include color option names only if they are visible in the image.
- If the images have no size chart, or it is unreadable, set found=false, rows=[] and explain why in reason.
- Write reason in Korean.`;

export async function extract(env, images, group) {
  const client = new Anthropic({ apiKey: env.ANTHROPIC_API_KEY.trim(), timeout: 60000, maxRetries: 0 });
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
        ...images.map(({ image, mediaType }) => ({ type: 'image', source: { type: 'base64', media_type: mediaType, data: image } })),
        { type: 'text', text: [
          images.length > 1 ? `캡처 ${images.length}장은 같은 상품의 사이즈표를 나눠 찍은 것입니다. 합쳐서 읽어 주세요.` : '이 캡처에서 실측 사이즈표를 읽어 주세요.',
          GROUP_HINT[group] ?? '',
        ].filter(Boolean).join('\n') },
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
  const seen = new Set();
  const rows = (Array.isArray(data.rows) ? data.rows : []).slice(0, 30).map((r) => {
    const values = {};
    for (const m of Array.isArray(r?.measurements) ? r.measurements : []) {
      if (MEASURE_KEYS.includes(m?.key) && Number.isFinite(m.value) && m.value > 0 && m.value < 1000) {
        values[m.key] = Math.round(m.value * 10) / 10;
      }
    }
    return { size: str(r?.size, 20), values };
  }).filter((r) => r.size && Object.keys(r.values).length && !seen.has(r.size) && seen.add(r.size));

  const reason = str(data.reason, 300);
  if (data.found !== true || !rows.length) return notFound(reason);
  return {
    found: true,
    reason,
    colors: (Array.isArray(data.colors) ? data.colors : []).map((c) => str(c, 40)).filter(Boolean).slice(0, 30),
    keys: MEASURE_KEYS.filter((key) => rows.some((row) => Object.hasOwn(row.values, key))),
    rows,
  };
}

const notFound = (reason) => ({ found: false, reason, colors: [], keys: [], rows: [] });

// ---------- 품번 조회 ----------

// 브랜드별로 검색할 사이트 (모르는 브랜드는 제한 없이 검색)
const BRAND_DOMAINS = {
  '마인드브릿지': ['musinsa.com', 'mindbridge.co.kr'],
  '무신사 스탠다드': ['musinsa.com'],
  '스파오': ['spao.com', 'musinsa.com'],
  '에잇세컨즈': ['ssfshop.com', 'musinsa.com'],
};

const REPORT_TOOL = {
  name: 'report_product',
  description: 'Report the product found for the brand and product code. Call it exactly once, at the end.',
  strict: true,
  input_schema: {
    type: 'object',
    properties: {
      found: { type: 'boolean', description: 'true only if a search result clearly shows this exact product code' },
      productName: { type: 'string', description: 'Product name as written on the shop page, in Korean. Empty if not found.' },
      category: { type: 'string', enum: CATEGORY_KEYS },
      productUrl: { type: 'string', description: 'https URL of this product\'s own page (for example https://www.musinsa.com/products/123), or empty. Never a search, list or campaign page.' },
      reason: { type: 'string', description: 'One short sentence in Korean' },
    },
    required: ['found', 'productName', 'category', 'productUrl', 'reason'],
    additionalProperties: false,
  },
};

const IDENTIFY_SYSTEM = `You find a clothing product from its brand and product code (품번) for a personal wardrobe app.
Steps:
1. Fetch the Musinsa search URL given in the message with web_fetch. Musinsa's own search finds products by code,
   so a listed product whose brand matches the given brand counts as the exact product, even if the code is not shown.
   If several products of that brand are listed, use the one whose name or URL best matches; if unclear, report found=false.
2. Only if that page lists no product of the brand, search the web once with the product code.
Read only fetched or searched content; do not guess. Then call report_product once.

category must be one of:
tee_long=긴팔 티셔츠/맨투맨/후드티, tee_short=반팔 티셔츠, knit=니트/스웨터, shirt=셔츠/블라우스, cardigan=가디건,
coat=코트, slacks=슬랙스/트라우저/면바지, jeans=청바지/데님 팬츠, sneakers=운동화/스니커즈,
dress_shoes=구두/로퍼/부츠, etc=anything else (자켓, 패딩, 반바지, 원피스, 가방 등).

If nothing matches, set found=false, productName="", category="etc".
Write productName as the shop shows it, without the brand name and without color counts like "- 5color".`;

export async function identify(env, brand, code) {
  const client = new Anthropic({ apiKey: env.ANTHROPIC_API_KEY.trim(), timeout: 80000, maxRetries: 0 });
  const domains = BRAND_DOMAINS[brand];
  const tools = [
    // 무신사는 robots.txt에서 Claude-User를 허용한다. 검색 결과 페이지는 서버에서 그려져 상품 목록이 텍스트로 온다.
    { type: 'web_fetch_20260318', name: 'web_fetch', max_uses: 1, allowed_domains: ['musinsa.com'], max_content_tokens: 6000 },
    { type: 'web_search_20260318', name: 'web_search', max_uses: 1, ...(domains ? { allowed_domains: domains } : {}) },
    REPORT_TOOL,
  ];
  const searchUrl = `https://www.musinsa.com/search/goods?keyword=${encodeURIComponent(code)}`;
  const messages = [{ role: 'user', content: `브랜드: ${brand}\n품번: ${code}\n무신사 검색: ${searchUrl}` }];
  let container;
  for (let turn = 0; turn < 3; turn++) {
    const message = await client.beta.messages.create({
      model: MODEL,
      max_tokens: 4000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      system: IDENTIFY_SYSTEM,
      output_config: { effort: 'low' },
      tools,
      ...(container ? { container } : {}),
      messages,
    });
    console.log('identify usage', JSON.stringify({ model: message.model, stop: message.stop_reason, usage: message.usage }));
    if (message.container?.id) container = message.container.id;

    const report = message.content.find((b) => b.type === 'tool_use' && b.name === 'report_product');
    if (report) return sanitizeProduct(report.input);
    if (message.stop_reason === 'refusal') return productNotFound('Claude가 이 요청을 처리하지 않았어요.');
    if (message.stop_reason !== 'pause_turn') break;
    messages.push({ role: 'assistant', content: message.content });
  }
  return productNotFound('상품 정보를 찾지 못했어요.');
}

function sanitizeProduct(data) {
  const str = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
  const productName = str(data?.productName, 200);
  const reason = str(data?.reason, 300);
  if (data?.found !== true || !productName) return productNotFound(reason || '상품을 찾지 못했어요.');
  let productUrl = '';
  try {
    const url = new URL(str(data.productUrl, 2048));
    // 검색 결과의 캠페인·목록 페이지가 아니라 상품 페이지 주소만 받는다.
    if (url.protocol === 'https:' && /\/(products?|goods)\/[^/]*\d/i.test(url.pathname)) productUrl = url.href;
  } catch { /* 링크 없음 */ }
  return {
    found: true,
    productName,
    category: CATEGORY_KEYS.includes(data.category) ? data.category : 'etc',
    productUrl,
    reason,
  };
}

const productNotFound = (reason) => ({ found: false, productName: '', category: 'etc', productUrl: '', reason });
