import { mkdir, readFile, writeFile, rename, rm, readdir, stat } from 'node:fs/promises';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import {
  MAX_UPLOAD_BYTES,
  EXTENSION_MIMES,
  detectImageType,
  extensionForMime,
  normaliseBaseUrl,
  parseDataImage,
  pollinationsUrl,
  redactText,
  sanitiseDisplay,
  validatePrompt,
} from './core.js';

export const CREDENTIAL_KEY = 'dsh-wallpaper/custom';
const REQUEST_TIMEOUT_MS = 120_000;
const DEFAULT_BASE_URL = 'https://api.openai.com/v1/images/generations';
const DEFAULT_MODEL = 'gpt-image-1';
const BUILTIN_FREE_INTERVAL_SECONDS = 45;
const FILENAME_RE = /^wl-[a-z0-9-]+\.(png|jpg|webp)$/;
const ASSET_NAME_RE = /^wl-[a-z0-9-]+\.(png|jpg|webp)$/;

function defaultAi() {
  return { provider: 'builtin', baseUrl: DEFAULT_BASE_URL, model: DEFAULT_MODEL };
}

function defaultState() {
  return { version: 1, wallpaper: null, fit: 'cover', dim: 0, ai: defaultAi() };
}

function validModel(value) {
  if (typeof value !== 'string') throw new Error('请填写图像模型名称。');
  const model = value.trim();
  if (!model) throw new Error('请填写图像模型名称。');
  if (model.length > 128 || !/^[A-Za-z0-9._:/-]+$/.test(model)) throw new Error('模型名称格式无效，只允许字母、数字及 . _ : / -。');
  return model;
}

function generatedDimensions(aspect, provider) {
  const landscape = provider === 'custom' ? [1536, 1024] : [1344, 768];
  if (aspect === 'portrait') return provider === 'custom' ? [1024, 1536] : [768, 1344];
  if (aspect === 'square') return [1024, 1024];
  return landscape;
}

function copyPublicWallpaper(wallpaper) {
  return wallpaper ? { ...wallpaper } : null;
}

function compactErrorText(value, secrets = []) {
  let text = String(value ?? '').trim();
  try {
    const parsed = JSON.parse(text);
    text = parsed?.error?.message ?? parsed?.message ?? text;
  } catch {
    /* Plain text error from a non-JSON upstream. */
  }
  text = redactText(text, secrets).replace(/\s+/g, ' ').trim();
  return text.length > 220 ? `${text.slice(0, 220)}…` : text;
}

function networkFailure(error, label, secrets = []) {
  if (error?.name === 'TimeoutError' || error?.name === 'AbortError') {
    return new Error(`${label}响应超时，请稍后重试或更换接口。`);
  }
  const detail = redactText(error?.message ?? String(error), secrets);
  return new Error(`${label}请求失败：${detail || '网络连接异常'}`);
}

export class WallpaperService {
  constructor({ root, credentials, fetchImpl } = {}) {
    if (!root) throw new Error('WallpaperService 需要数据目录。');
    this.root = path.resolve(root);
    this.assetsDir = path.join(this.root, 'assets');
    this.statePath = path.join(this.root, 'state.json');
    this.credentials = credentials;
    this.fetch = fetchImpl ?? globalThis.fetch;
    this.state = defaultState();
    this.queue = Promise.resolve();
  }

  async init() {
    await mkdir(this.assetsDir, { recursive: true });
    let raw = null;
    try {
      raw = JSON.parse(await readFile(this.statePath, 'utf8'));
    } catch {
      raw = null;
    }
    const defaults = defaultState();
    const display = sanitiseDisplay(raw ?? {}, { fit: 'cover', dim: 0 });
    const ai = raw?.ai && typeof raw.ai === 'object' ? raw.ai : {};
    let baseUrl = DEFAULT_BASE_URL;
    try { baseUrl = normaliseBaseUrl(ai.baseUrl || DEFAULT_BASE_URL); } catch { baseUrl = DEFAULT_BASE_URL; }
    let model = DEFAULT_MODEL;
    try { model = validModel(ai.model || DEFAULT_MODEL); } catch { model = DEFAULT_MODEL; }
    let wallpaper = null;
    if (raw?.wallpaper && typeof raw.wallpaper === 'object') {
      const candidate = raw.wallpaper;
      const filename = typeof candidate.filename === 'string' ? candidate.filename : '';
      const ext = filename.split('.').pop();
      const kindOk = candidate.kind === 'upload' || candidate.kind === 'ai';
      const sourceOk = candidate.source === 'local' || candidate.source === 'builtin' || candidate.source === 'custom';
      if (FILENAME_RE.test(filename) && EXTENSION_MIMES[ext] && kindOk && sourceOk) {
        try {
          const info = await stat(path.join(this.assetsDir, filename));
          if (info.isFile()) {
            wallpaper = {
              id: typeof candidate.id === 'string' && candidate.id ? candidate.id : filename.replace(/\.[^.]+$/, ''),
              filename,
              kind: candidate.kind,
              source: candidate.source,
              updatedAt: typeof candidate.updatedAt === 'string' ? candidate.updatedAt : new Date(info.mtimeMs).toISOString(),
            };
          }
        } catch { /* Missing asset: treat wallpaper as reset. */ }
      }
    }
    this.state = {
      version: 1,
      wallpaper,
      fit: display.fit,
      dim: display.dim,
      ai: { provider: ai.provider === 'custom' ? 'custom' : 'builtin', baseUrl, model },
    };
    // State is authoritative. Leftover assets from an interrupted write are harmless and can be pruned.
    try {
      for (const name of await readdir(this.assetsDir)) {
        if (!wallpaper || name !== wallpaper.filename) await rm(path.join(this.assetsDir, name), { force: true });
      }
    } catch { /* Pruning is best-effort and never blocks startup. */ }
  }

  _exclusive(task) {
    const run = this.queue.then(task, task);
    this.queue = run.then(() => undefined, () => undefined);
    return run;
  }

  async _persist() {
    const disk = {
      version: 1,
      wallpaper: this.state.wallpaper,
      fit: this.state.fit,
      dim: this.state.dim,
      ai: { provider: this.state.ai.provider, baseUrl: this.state.ai.baseUrl, model: this.state.ai.model },
    };
    const temp = `${this.statePath}.${randomBytes(4).toString('hex')}.tmp`;
    await writeFile(temp, `${JSON.stringify(disk, null, 2)}\n`, 'utf8');
    try {
      await rename(temp, this.statePath);
    } catch (error) {
      await rm(temp, { force: true });
      throw error;
    }
  }

  async _readStoredKey() {
    if (!this.credentials?.readRecord) return '';
    let record;
    try {
      record = await this.credentials.readRecord(CREDENTIAL_KEY);
    } catch {
      throw new Error('无法读取 DSH 凭据库，请稍后重试。');
    }
    return record?.kind === 'api-key' && typeof record.key === 'string' ? record.key.trim() : '';
  }

  async _writeStoredKey(key) {
    if (!this.credentials?.modifyRecord) throw new Error('DSH 凭据服务不可用，无法安全保存 API Key。');
    if (typeof key !== 'string' || !key.trim() || key.length > 10_000) throw new Error('API Key 无效。');
    await this.credentials.modifyRecord(CREDENTIAL_KEY, async () => ({ kind: 'api-key', key: key.trim() }));
  }

  async _hasKey() {
    try { return Boolean(await this._readStoredKey()); } catch { return false; }
  }

  async _publicState() {
    return {
      wallpaper: copyPublicWallpaper(this.state.wallpaper),
      fit: this.state.fit,
      dim: this.state.dim,
      ai: {
        provider: this.state.ai.provider,
        baseUrl: this.state.ai.baseUrl,
        model: this.state.ai.model,
        hasKey: await this._hasKey(),
      },
    };
  }

  async getState() {
    await this.queue;
    return this._publicState();
  }

  async _removeAsset(filename) {
    if (!filename || !FILENAME_RE.test(filename)) return;
    await rm(path.join(this.assetsDir, filename), { force: true });
  }

  async _saveImageInternal(input, meta = {}) {
    const bytes = Buffer.isBuffer(input) ? input : Buffer.from(input);
    if (bytes.length > MAX_UPLOAD_BYTES) throw new Error('图片不能超过 20 MiB。');
    const mime = detectImageType(bytes);
    if (!mime) throw new Error('不支持的图片格式，仅支持 PNG、JPG、WebP。');
    const kind = meta.kind === 'ai' ? 'ai' : 'upload';
    const source = kind === 'upload' ? 'local' : meta.source === 'custom' ? 'custom' : 'builtin';
    const ext = extensionForMime(mime);
    const id = `wl-${Date.now().toString(36)}-${randomBytes(4).toString('hex')}`;
    const filename = `${id}.${ext}`;
    const target = path.join(this.assetsDir, filename);
    const temp = path.join(this.assetsDir, `.tmp-${id}`);
    await mkdir(this.assetsDir, { recursive: true });
    await writeFile(temp, bytes);
    await rename(temp, target);
    const previous = this.state.wallpaper;
    const wallpaper = { id, filename, kind, source, updatedAt: new Date().toISOString() };
    this.state.wallpaper = wallpaper;
    try {
      await this._persist();
    } catch (error) {
      this.state.wallpaper = previous;
      await rm(target, { force: true });
      throw error;
    }
    if (previous?.filename && previous.filename !== filename) await this._removeAsset(previous.filename).catch(() => {});
    return this.state.wallpaper;
  }

  async saveImage(bytes, meta = {}) {
    return this._exclusive(async () => {
      await this._saveImageInternal(bytes, meta);
      return this._publicState();
    });
  }

  async updateDisplay(input) {
    return this._exclusive(async () => {
      const next = sanitiseDisplay(input, { fit: this.state.fit, dim: this.state.dim });
      this.state.fit = next.fit;
      this.state.dim = next.dim;
      await this._persist();
      return this._publicState();
    });
  }

  async reset() {
    return this._exclusive(async () => {
      const previous = this.state.wallpaper;
      this.state.wallpaper = null;
      await this._persist();
      if (previous?.filename) await this._removeAsset(previous.filename).catch(() => {});
      return this._publicState();
    });
  }

  async readAsset(name) {
    if (typeof name !== 'string' || !ASSET_NAME_RE.test(name)) throw new Error('无效的图片名称。');
    const ext = name.split('.').pop();
    try {
      const bytes = await readFile(path.join(this.assetsDir, name));
      return { bytes, contentType: EXTENSION_MIMES[ext] };
    } catch {
      throw new Error('图片不存在或已被移除。');
    }
  }

  async saveCustomConfig(input = {}) {
    return this._exclusive(async () => {
      const baseUrl = normaliseBaseUrl(input.baseUrl ?? this.state.ai.baseUrl);
      const model = validModel(input.model ?? this.state.ai.model);
      const apiKey = typeof input.apiKey === 'string' ? input.apiKey.trim() : '';
      if (input.clearKey === true) {
        if (!this.credentials?.deleteRecord) throw new Error('DSH 凭据服务不可用，无法清除 API Key。');
        await this.credentials.deleteRecord(CREDENTIAL_KEY);
      } else if (apiKey && input.saveKey !== false) {
        await this._writeStoredKey(apiKey);
      }
      this.state.ai = { provider: 'custom', baseUrl, model };
      await this._persist();
      return this._publicState();
    });
  }

  async clearCustomKey() {
    return this._exclusive(async () => {
      if (this.credentials?.deleteRecord) await this.credentials.deleteRecord(CREDENTIAL_KEY);
      return this._publicState();
    });
  }

  async _readImageResponse(response, secrets = []) {
    const lengthHeader = Number(response.headers?.get?.('content-length'));
    if (Number.isFinite(lengthHeader) && lengthHeader > MAX_UPLOAD_BYTES) throw new Error('生成的图片超过 20 MiB，已拒绝保存。');
    let raw;
    try { raw = await response.arrayBuffer(); } catch (error) { throw networkFailure(error, '读取生成图片', secrets); }
    if (raw.byteLength > MAX_UPLOAD_BYTES) throw new Error('生成的图片超过 20 MiB，已拒绝保存。');
    const bytes = Buffer.from(raw);
    if (!detectImageType(bytes)) throw new Error('生成服务返回的内容不是有效的 PNG、JPG 或 WebP 图片。');
    return bytes;
  }

  async _generateBuiltin(prompt, aspect) {
    const [width, height] = generatedDimensions(aspect, 'builtin');
    const url = pollinationsUrl({ prompt, width, height });
    let response;
    try {
      response = await this.fetch(url, { method: 'GET', headers: { accept: 'image/png,image/jpeg,image/webp,image/*' }, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
    } catch (error) {
      throw networkFailure(error, '内置生成服务', []);
    }
    if (!response.ok) {
      if (response.status === 402 || response.status === 429) {
        const retryHeader = Number.parseInt(response.headers?.get?.('retry-after') ?? '', 10);
        const waitSeconds = Number.isFinite(retryHeader) && retryHeader > 0 ? Math.min(retryHeader, 300) : BUILTIN_FREE_INTERVAL_SECONDS;
        throw new Error(`内置生成服务免费额度已用尽：每 ${BUILTIN_FREE_INTERVAL_SECONDS} 秒限生成 1 张，请在约 ${waitSeconds} 秒后重试，或切换到自定义接口。`);
      }
      throw new Error(`内置生成服务暂时不可用（HTTP ${response.status}），请稍后重试或切换到自定义接口。`);
    }
    return this._readImageResponse(response, []);
  }

  async _fetchRemoteImage(rawUrl, key) {
    if (typeof rawUrl === 'string' && rawUrl.startsWith('data:image/')) return parseDataImage(rawUrl).bytes;
    let url;
    try { url = new URL(rawUrl); } catch { throw new Error('自定义接口返回的图片地址无效。'); }
    if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Error('自定义接口返回的图片地址必须使用 http 或 https。');
    if (url.username || url.password) throw new Error('自定义接口返回的图片地址不能包含登录凭据。');
    let response;
    try {
      response = await this.fetch(url.toString(), { method: 'GET', headers: { accept: 'image/png,image/jpeg,image/webp,image/*' }, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
    } catch (error) {
      throw networkFailure(error, '下载生成图片', [key]);
    }
    if (!response.ok) throw new Error(`下载生成图片失败（HTTP ${response.status}）。`);
    return this._readImageResponse(response, [key]);
  }

  async _generateCustom(input, prompt, aspect) {
    let baseUrl;
    try {
      baseUrl = normaliseBaseUrl(typeof input.baseUrl === 'string' && input.baseUrl.trim() ? input.baseUrl : this.state.ai.baseUrl);
    } catch (error) { throw new Error(error.message); }
    const model = validModel(typeof input.model === 'string' && input.model.trim() ? input.model : this.state.ai.model);
    let key = typeof input.apiKey === 'string' ? input.apiKey.trim() : '';
    if (!key) key = await this._readStoredKey();
    if (!key) throw new Error('请先填写 API Key 并保存自定义接口设置。');
    if (input.saveKey === true && typeof input.apiKey === 'string' && input.apiKey.trim()) {
      await this._writeStoredKey(key);
    }
    const [width, height] = generatedDimensions(aspect, 'custom');
    let response;
    try {
      response = await this.fetch(baseUrl, {
        method: 'POST',
        headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json', accept: 'application/json, image/*' },
        body: JSON.stringify({ model, prompt, n: 1, size: `${width}x${height}`, response_format: 'b64_json' }),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
    } catch (error) {
      throw networkFailure(error, '自定义接口', [key]);
    }
    const contentType = response.headers?.get?.('content-type') ?? '';
    if (!response.ok) {
      let detail = '';
      try { detail = compactErrorText(await response.text(), [key]); } catch { /* Status alone still gives a useful error. */ }
      throw new Error(`自定义接口返回 HTTP ${response.status}${detail ? `：${detail}` : '，请检查服务状态与配置。'}`);
    }
    let bytes;
    if (contentType.startsWith('image/')) {
      bytes = await this._readImageResponse(response, [key]);
    } else {
      let text;
      try { text = await response.text(); } catch (error) { throw networkFailure(error, '读取自定义接口响应', [key]); }
      if (Buffer.byteLength(text, 'utf8') > 45 * 1024 * 1024) throw new Error('自定义接口响应过大，已拒绝保存。');
      let payload;
      try { payload = JSON.parse(text); } catch { throw new Error('自定义接口返回了无法解析的响应，请确认它兼容 OpenAI images/generations。'); }
      const item = Array.isArray(payload?.data) ? payload.data[0] : null;
      if (item && typeof item.b64_json === 'string' && item.b64_json.trim()) {
        let base64 = item.b64_json.trim();
        if (base64.startsWith('data:image/')) {
          bytes = parseDataImage(base64).bytes;
        } else {
          base64 = base64.replace(/\s+/g, '');
          if (Math.floor(base64.length * 3 / 4) > MAX_UPLOAD_BYTES + 4) throw new Error('生成的图片超过 20 MiB，已拒绝保存。');
          bytes = Buffer.from(base64, 'base64');
          if (!detectImageType(bytes)) throw new Error('自定义接口返回的 base64 不是有效的 PNG、JPG 或 WebP 图片。');
        }
      } else if (item && typeof item.url === 'string' && item.url.trim()) {
        bytes = await this._fetchRemoteImage(item.url.trim(), key);
      } else {
        const upstreamMessage = compactErrorText(payload?.error?.message ?? payload?.message ?? '', [key]);
        throw new Error(`自定义接口未返回图片${upstreamMessage ? `：${upstreamMessage}` : '，请确认它兼容 OpenAI images/generations。'}`);
      }
    }
    if (bytes.length > MAX_UPLOAD_BYTES) throw new Error('生成的图片超过 20 MiB，已拒绝保存。');
    this.state.ai = { provider: 'custom', baseUrl, model };
    return this._saveImageInternal(bytes, { kind: 'ai', source: 'custom' });
  }

  async generate(input = {}) {
    return this._exclusive(async () => {
      if (input?.provider !== 'builtin' && input?.provider !== 'custom') throw new Error('不支持的生成方式。');
      const checked = validatePrompt(input.prompt);
      if (!checked.ok) throw new Error(checked.error);
      const aspect = input.aspect === 'square' || input.aspect === 'portrait' ? input.aspect : 'landscape';
      if (input.provider === 'builtin') {
        const bytes = await this._generateBuiltin(checked.value, aspect);
        this.state.ai.provider = 'builtin';
        await this._saveImageInternal(bytes, { kind: 'ai', source: 'builtin' });
      } else {
        await this._generateCustom(input, checked.value, aspect);
      }
      return this._publicState();
    });
  }

  dispose() {
    // In-flight work is bounded by AbortSignal timeouts; nothing persistent to release here.
  }
}
