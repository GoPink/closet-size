const MAX_IMAGE_BASE64 = 5 * 1024 * 1024;
export const MAX_IMAGES = 3;
const MAX_TOTAL_BASE64 = 8 * 1024 * 1024;
const MAX_REQUEST_BYTES = MAX_TOTAL_BASE64 + 4096;
const GROUPS = ['top', 'pants', 'shoes', 'etc'];
const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;

export class ImageRequestError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function tooLarge() {
  return new ImageRequestError(413, 'too_large', '캡처 파일이 너무 커요. 크기를 줄여 다시 올려 주세요.');
}

const badRequest = () => new ImageRequestError(400, 'bad_request', '요청 형식이 잘못됐어요.');

/** JSON 객체 본문을 크기 제한 안에서 읽는다. */
export async function readJsonRequest(request, maxBytes = MAX_REQUEST_BYTES) {
  const contentType = request.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase();
  if (contentType !== 'application/json') {
    throw new ImageRequestError(415, 'content_type', 'JSON 요청만 보낼 수 있어요.');
  }
  if (Number(request.headers.get('Content-Length')) > maxBytes) throw tooLarge();

  let body;
  try {
    body = JSON.parse(await readBody(request.body, maxBytes));
  } catch (err) {
    if (err instanceof ImageRequestError) throw err;
    throw badRequest();
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw badRequest();
  return body;
}

/** { images: [{image, mediaType}] (1~3장), group } 또는 예전 형식 { image, mediaType } */
export async function readImageRequest(request) {
  const body = await readJsonRequest(request);
  const images = Array.isArray(body.images) ? body.images : [{ image: body.image, mediaType: body.mediaType }];
  if (!images.length || images.length > MAX_IMAGES) {
    throw new ImageRequestError(400, 'bad_image', `캡처는 1~${MAX_IMAGES}장까지 보낼 수 있어요.`);
  }
  let total = 0;
  for (const item of images) {
    const image = item?.image;
    if (typeof image === 'string') {
      total += image.length;
      if (image.length > MAX_IMAGE_BASE64 || total > MAX_TOTAL_BASE64) throw tooLarge();
    }
    if (!isImage(image, item?.mediaType)) {
      throw new ImageRequestError(400, 'bad_image', '이미지를 읽을 수 없어요. JPG, PNG, WebP 캡처를 올려 주세요.');
    }
  }
  const group = GROUPS.includes(body.group) ? body.group : 'etc';
  return { images: images.map(({ image, mediaType }) => ({ image, mediaType })), group };
}

async function readBody(stream, maxBytes) {
  if (!stream) return '';
  const decoder = new TextDecoder('utf-8', { fatal: true });
  const reader = stream.getReader();
  let bytes = 0;
  let text = '';
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) return text + decoder.decode();
      bytes += value.byteLength;
      if (bytes > maxBytes) {
        await reader.cancel().catch(() => {});
        throw tooLarge();
      }
      text += decoder.decode(value, { stream: true });
    }
  } finally {
    reader.releaseLock();
  }
}

function isImage(image, mediaType) {
  if (typeof image !== 'string' || image.length < 16 || image.length % 4 || !BASE64.test(image)) return false;
  const header = atob(image.slice(0, 16));
  if (mediaType === 'image/jpeg') return header.startsWith('\xff\xd8\xff');
  if (mediaType === 'image/png') return header.startsWith('\x89PNG\r\n\x1a\n');
  return mediaType === 'image/webp' && header.startsWith('RIFF') && header.slice(8, 12) === 'WEBP';
}
