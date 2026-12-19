import { parseDataImage, redactText } from './core.js';

export const ROUTE_PREFIX = '/dsh-wallpaper';
const MAX_UPLOAD_BODY = 30 * 1024 * 1024;
const MAX_JSON_BODY = 64 * 1024;
const IMAGE_NAME_RE = /^wl-[a-z0-9-]+\.(png|jpg|webp)$/;
const GET_ROUTES = new Set(['/state']);
const POST_ROUTES = new Set(['/upload', '/generate', '/display', '/reset', '/ai-config', '/ai-config/clear-key']);

class HttpFailure extends Error {
  constructor(status, message, code) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function responseHeaders(extra = {}) {
  return {
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    ...extra,
  };
}

function sendJson(res, status, payload, extraHeaders = {}) {
  if (res.destroyed || res.writableEnded) return;
  const text = JSON.stringify(payload);
  res.writeHead(status, responseHeaders({ 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': Buffer.byteLength(text), ...extraHeaders }));
  res.end(text);
}

function sendImage(res, asset) {
  if (res.destroyed || res.writableEnded) return;
  res.writeHead(200, responseHeaders({
    'Content-Type': asset.contentType,
    'Content-Length': asset.bytes.length,
    'Cache-Control': 'private, max-age=31536000, immutable',
  }));
  res.end(asset.bytes);
}

function readBody(req, limit, label) {
  return new Promise((resolve, reject) => {
    let total = 0;
    let settled = false;
    const chunks = [];
    const cleanup = () => {
      req.removeListener('data', onData);
      req.removeListener('end', onEnd);
      req.removeListener('error', onError);
      req.removeListener('aborted', onAborted);
    };
    const fail = (error) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(error);
      if (!req.readableEnded) req.resume();
    };
    const onData = (chunk) => {
      total += chunk.length;
      if (total > limit) {
        fail(new HttpFailure(413, `${label}过大，已拒绝接收。`, 'payload_too_large'));
        return;
      }
      chunks.push(chunk);
    };
    const onEnd = () => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(Buffer.concat(chunks).toString('utf8'));
    };
    const onError = (error) => fail(error);
    const onAborted = () => fail(new HttpFailure(400, '请求已中断。', 'aborted'));
    req.on('data', onData);
    req.on('end', onEnd);
    req.on('error', onError);
    req.on('aborted', onAborted);
  });
}

function errorStatus(error) {
  if (error instanceof HttpFailure) return error.status;
  const message = String(error?.message ?? '');
  if (/响应超时|请求超时/.test(message)) return 504;
  if (/内置生成服务|自定义接口返回|自定义接口请求失败|下载生成图片|生成服务返回|读取生成图片|上游/.test(message)) return 502;
  if (/图片不存在/.test(message)) return 404;
  if (/超过 20 MiB|过大|超过限制/.test(message)) return 413;
  if (/^无法读取 DSH|凭据服务不可用|DSH 凭据服务/.test(message)) return 500;
  if (/请求已中断/.test(message)) return 400;
  // Service validation errors are user-facing Chinese messages. Unexpected platform errors
  // are replaced by a generic response so local paths never reach the browser.
  if (/[\u4e00-\u9fff]/.test(message)) return 400;
  return 500;
}

function errorCode(status, error) {
  if (error instanceof HttpFailure && error.code) return error.code;
  if (status === 413) return 'payload_too_large';
  if (status === 404) return 'not_found';
  if (status === 504) return 'upstream_timeout';
  if (status === 502) return 'upstream_error';
  if (status >= 500) return 'internal_error';
  if (status === 405) return 'method_not_allowed';
  return 'invalid_request';
}

/**
 * HTTP adapter for the wallpaper host service. No request is dispatched until the
 * service has finished its asynchronous initialization.
 */
export function createHandler(service, { ready = Promise.resolve(), logger } = {}) {
  return async function handleWallpaperRequest(req, res) {
    const method = String(req.method ?? 'GET').toUpperCase();
    let pathname = '/';
    let secrets = [];
    try {
      await ready;
      let url;
      try { url = new URL(req.url ?? '/', 'http://127.0.0.1'); } catch { throw new HttpFailure(400, '请求地址无效。', 'invalid_request'); }
      pathname = url.pathname;
      const rest = pathname === ROUTE_PREFIX ? '/' : pathname.startsWith(`${ROUTE_PREFIX}/`) ? pathname.slice(ROUTE_PREFIX.length) : null;
      if (rest === null) throw new HttpFailure(404, '未找到该壁纸接口。', 'not_found');

      if (method === 'GET' && rest === '/state') {
        sendJson(res, 200, { ok: true, state: await service.getState() });
        return;
      }
      if (method === 'GET' && rest.startsWith('/image/')) {
        let name;
        try { name = decodeURIComponent(rest.slice('/image/'.length)); } catch { name = ''; }
        if (!IMAGE_NAME_RE.test(name)) throw new HttpFailure(404, '图片不存在或已被移除。', 'not_found');
        let asset;
        try { asset = await service.readAsset(name); } catch { throw new HttpFailure(404, '图片不存在或已被移除。', 'not_found'); }
        sendImage(res, asset);
        return;
      }
      if (method === 'POST' && POST_ROUTES.has(rest)) {
        let body = {};
        if (rest !== '/reset' && rest !== '/ai-config/clear-key') {
          const isUpload = rest === '/upload';
          const limit = isUpload ? MAX_UPLOAD_BODY : MAX_JSON_BODY;
          const label = isUpload ? '图片文件' : '请求数据';
          const declared = Number(req.headers['content-length']);
          if (Number.isFinite(declared) && declared > limit) throw new HttpFailure(413, `${label}过大，已拒绝接收。`, 'payload_too_large');
          const raw = await readBody(req, limit, label);
          if (!raw.trim()) throw new HttpFailure(400, '请求数据不能为空。', 'invalid_request');
          try { body = JSON.parse(raw); } catch { throw new HttpFailure(400, '请求数据格式无效。', 'invalid_request'); }
          if (!body || typeof body !== 'object' || Array.isArray(body)) throw new HttpFailure(400, '请求数据格式无效。', 'invalid_request');
          secrets = [typeof body.apiKey === 'string' ? body.apiKey : null].filter(Boolean);
        }
        let state;
        switch (rest) {
          case '/upload': {
            const image = parseDataImage(body.dataUrl);
            state = await service.saveImage(image.bytes, { kind: 'upload', source: 'local', filename: body.filename });
            break;
          }
          case '/generate':
            state = await service.generate({
              provider: body.provider,
              prompt: body.prompt,
              aspect: body.aspect,
              baseUrl: body.baseUrl,
              model: body.model,
              apiKey: body.apiKey,
              saveKey: body.saveKey === true,
            });
            break;
          case '/display':
            state = await service.updateDisplay({ fit: body.fit, dim: body.dim });
            break;
          case '/reset':
            state = await service.reset();
            break;
          case '/ai-config':
            state = await service.saveCustomConfig({ baseUrl: body.baseUrl, model: body.model, apiKey: body.apiKey, saveKey: body.saveKey !== false, clearKey: body.clearKey === true });
            break;
          case '/ai-config/clear-key':
            state = await service.clearCustomKey();
            break;
          default:
            throw new HttpFailure(404, '未找到该壁纸接口。', 'not_found');
        }
        sendJson(res, 200, { ok: true, state });
        return;
      }
      if (GET_ROUTES.has(rest) || POST_ROUTES.has(rest)) {
        sendJson(res, 405, { ok: false, error: '不支持的请求方法。', code: 'method_not_allowed' }, { Allow: GET_ROUTES.has(rest) ? 'GET' : 'POST' });
        return;
      }
      throw new HttpFailure(404, '未找到该壁纸接口。', 'not_found');
    } catch (error) {
      const status = errorStatus(error);
      const code = errorCode(status, error);
      const message = status >= 500 && code === 'internal_error' ? '壁纸服务内部错误，请稍后重试。' : String(error?.message ?? '请求失败。');
      try {
        logger?.warn?.(`[dsh-wallpaper] ${method} ${pathname} -> ${status}: ${redactText(String(error?.message ?? error), secrets)}`);
      } catch { /* Logging must never replace the HTTP error response. */ }
      if (!res.headersSent) sendJson(res, status, { ok: false, error: message, code });
      else if (!res.writableEnded) res.end();
    }
  };
}
