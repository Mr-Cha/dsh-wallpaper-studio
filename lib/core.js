export const MAX_UPLOAD_BYTES = 20 * 1024 * 1024;
export const MAX_PROMPT_CHARS = 1000;
export const MIN_IMAGE_EDGE = 512;
export const MAX_IMAGE_EDGE = 2048;
export const MIME_EXTENSIONS = Object.freeze({ 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' });
export const EXTENSION_MIMES = Object.freeze({ png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp' });

export function validatePrompt(value) {
  if (typeof value !== 'string') return { ok: false, error: '请填写提示词，描述想要的壁纸画面。' };
  const prompt = value.trim();
  if (!prompt) return { ok: false, error: '请填写提示词，描述想要的壁纸画面。' };
  if (prompt.length > MAX_PROMPT_CHARS) return { ok: false, error: `提示词不能超过 ${MAX_PROMPT_CHARS} 个字符。` };
  return { ok: true, value: prompt };
}

function asBytes(input) {
  if (input instanceof Uint8Array) return Buffer.from(input.buffer, input.byteOffset, input.byteLength);
  if (input instanceof ArrayBuffer) return Buffer.from(input);
  return null;
}

export function detectImageType(input) {
  const bytes = asBytes(input);
  if (!bytes) return null;
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47 && bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a) return 'image/png';
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  if (bytes.length >= 12 && bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  return null;
}

export function sanitiseDisplay(input, previous = { fit: 'cover', dim: 0 }) {
  const baseFit = previous && (previous.fit === 'contain' || previous.fit === 'cover') ? previous.fit : 'cover';
  const baseDim = previous && Number.isFinite(Number(previous.dim)) ? Math.min(80, Math.max(0, Math.round(Number(previous.dim)))) : 0;
  if (!input || typeof input !== 'object') return { fit: baseFit, dim: baseDim };
  const fit = input.fit === 'contain' || input.fit === 'cover' ? input.fit : baseFit;
  const numeric = typeof input.dim === 'number' ? input.dim : Number.NaN;
  const dim = Number.isFinite(numeric) ? Math.min(80, Math.max(0, Math.round(numeric))) : baseDim;
  return { fit, dim };
}

export function parseDataImage(input) {
  const raw = asBytes(input);
  if (raw) {
    const mime = detectImageType(raw);
    if (!mime) throw new Error('图片格式无效，仅支持 PNG、JPG、WebP。');
    return { bytes: raw, mime };
  }
  if (typeof input !== 'string') throw new Error('图片数据无效。');
  const match = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=\s]+)$/.exec(input.trim());
  if (!match) throw new Error('图片数据无效，仅支持 PNG、JPG、WebP 的 base64 数据。');
  const mime = match[1];
  const base64 = match[2].replace(/\s+/g, '');
  if (!base64 || base64.length % 4 !== 0 || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(base64)) {
    throw new Error('图片数据无效，base64 编码损坏。');
  }
  const bytes = Buffer.from(base64, 'base64');
  if (!bytes.length) throw new Error('图片数据无效。');
  const actual = detectImageType(bytes);
  if (!actual) throw new Error('图片数据无效，仅支持 PNG、JPG、WebP。');
  if (actual !== mime) throw new Error('图片内容与声明格式不匹配。');
  return { bytes, mime };
}

function clampInt(value, fallback, min, max) {
  const number = Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.min(max, Math.max(min, Math.round(number)));
}

export function pollinationsUrl({ prompt, width = 1344, height = 768, seed, model = 'sana' } = {}) {
  const checked = validatePrompt(prompt);
  if (!checked.ok) throw new Error(checked.error);
  const w = clampInt(width, 1344, MIN_IMAGE_EDGE, MAX_IMAGE_EDGE);
  const h = clampInt(height, 768, MIN_IMAGE_EDGE, MAX_IMAGE_EDGE);
  const safeModel = typeof model === 'string' && /^[a-zA-Z0-9._-]{1,64}$/.test(model) ? model : 'sana';
  const safeSeed = Number.isSafeInteger(seed) ? Math.abs(seed) : Math.floor(Math.random() * 2_147_483_647);
  const url = new URL(`https://image.pollinations.ai/prompt/${encodeURIComponent(checked.value)}`);
  url.searchParams.set('width', String(w));
  url.searchParams.set('height', String(h));
  url.searchParams.set('seed', String(safeSeed));
  url.searchParams.set('model', safeModel);
  url.searchParams.set('nologo', 'true');
  return url.toString();
}

export function redactText(value, secrets = []) {
  let text = String(value ?? '');
  for (const secret of secrets) {
    if (typeof secret === 'string' && secret.length >= 4) text = text.split(secret).join('[REDACTED]');
  }
  return text
    .replace(/\bsk-[A-Za-z0-9_-]{6,}\b/g, '[REDACTED]')
    .replace(/(authorization\s*[:=]\s*(?:bearer\s+)?)[^\s,;"']+/gi, '$1[REDACTED]')
    .replace(/((?:api[_-]?key|token)["'\s:=]+)[^\s,;"'}]+/gi, '$1[REDACTED]');
}

export function normaliseBaseUrl(value) {
  if (typeof value !== 'string' || !value.trim()) throw new Error('请填写自定义 API 地址。');
  let url;
  try {
    url = new URL(value.trim());
  } catch {
    throw new Error('自定义 API 地址格式无效。');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Error('自定义 API 地址必须使用 http 或 https。');
  if (url.username || url.password) throw new Error('自定义 API 地址不能包含用户名或密码。');
  if (url.search || url.hash) throw new Error('自定义 API 地址不能包含查询参数或片段。');
  const path = url.pathname.replace(/\/+$/, '');
  url.pathname = path.endsWith('/images/generations') ? path : `${path}/images/generations`;
  return url.toString();
}

export function extensionForMime(mime) {
  const ext = MIME_EXTENSIONS[mime];
  if (!ext) throw new Error('不支持的图片格式，仅支持 PNG、JPG、WebP。');
  return ext;
}
