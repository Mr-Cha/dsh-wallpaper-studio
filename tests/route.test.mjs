import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { WallpaperService } from '../lib/service.js';
import { createHandler } from '../lib/http.js';
import { createWallpaperPlugin, apply, inject, name } from '../index.js';

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64');

function fakeCredentials() {
  const records = new Map();
  return {
    records,
    async readRecord(key) { return records.get(String(key)); },
    async modifyRecord(key, mutate) { const next = await mutate(records.get(String(key))); if (next !== undefined) records.set(String(key), next); return records.get(String(key)); },
    async deleteRecord(key) { records.delete(String(key)); },
  };
}

async function makeServer(t, { fetchImpl } = {}) {
  const root = await mkdtemp(path.join(tmpdir(), 'dsh-wallpaper-route-'));
  const credentials = fakeCredentials();
  const service = new WallpaperService({ root, credentials, fetchImpl });
  const ready = service.init();
  const logs = [];
  const handler = createHandler(service, { ready, logger: { warn: (line) => logs.push(line) } });
  const server = http.createServer((req, res) => { handler(req, res); });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const base = `http://127.0.0.1:${port}/dsh-wallpaper`;
  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    await rm(root, { recursive: true, force: true });
  });
  return { root, credentials, service, base, logs };
}

async function call(base, route, init) {
  const response = await fetch(`${base}${route}`, init);
  const text = await response.text();
  let json;
  try { json = JSON.parse(text); } catch { json = null; }
  return { response, text, json };
}

const post = (body) => ({ method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

test('plugin exports metadata and registers the prefix route with cleanup', async (t) => {
  assert.equal(name, 'wallpaper');
  assert.deepEqual(inject, ['webServer', 'credentials']);
  const root = await mkdtemp(path.join(tmpdir(), 'dsh-wallpaper-plugin-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const effects = [];
  const registered = [];
  const ctx = {
    credentials: fakeCredentials(),
    logger: { warn() {} },
    effect(fn, label) { const dispose = fn(); effects.push({ dispose, label }); },
    webServer: { register(route) { registered.push(route); return () => { route.closed = true; }; } },
  };
  const plugin = createWallpaperPlugin(ctx, { root });
  await plugin.ready;
  assert.equal((await plugin.service.getState()).wallpaper, null);
  apply(ctx);
  assert.equal(registered.length, 1);
  assert.equal(registered[0].kind, 'prefix');
  assert.equal(registered[0].path, '/dsh-wallpaper');
  assert.equal(typeof registered[0].handler, 'function');
  assert.equal(effects.length, 2);
  for (const effect of effects) if (typeof effect.dispose === 'function') effect.dispose();
  assert.equal(registered[0].closed, true);
});

test('state, upload, image serving, display and reset work over HTTP', async (t) => {
  const { base, root } = await makeServer(t);
  const initial = await call(base, '/state');
  assert.equal(initial.response.status, 200);
  assert.equal(initial.json.ok, true);
  assert.equal(initial.json.state.wallpaper, null);
  assert.match(initial.response.headers.get('cache-control'), /no-store/);
  assert.equal(initial.response.headers.get('x-content-type-options'), 'nosniff');

  const bad = await call(base, '/upload', post({ dataUrl: 'data:image/png;base64,' + Buffer.from('<svg/>').toString('base64') }));
  assert.equal(bad.response.status, 400);
  assert.equal(bad.json.ok, false);
  assert.ok(bad.json.error);

  const uploaded = await call(base, '/upload', post({ dataUrl: `data:image/png;base64,${PNG.toString('base64')}`, filename: 'pixel.png' }));
  assert.equal(uploaded.response.status, 200, uploaded.text);
  assert.equal(uploaded.json.ok, true);
  assert.equal(uploaded.json.state.wallpaper.source, 'local');
  const filename = uploaded.json.state.wallpaper.filename;
  const imageResponse = await fetch(`${base}/image/${filename}`);
  assert.equal(imageResponse.status, 200);
  assert.equal(imageResponse.headers.get('content-type'), 'image/png');
  assert.equal(imageResponse.headers.get('x-content-type-options'), 'nosniff');
  assert.deepEqual(Buffer.from(await imageResponse.arrayBuffer()), PNG);

  const displayed = await call(base, '/display', post({ fit: 'contain', dim: 999 }));
  assert.equal(displayed.response.status, 200);
  assert.equal(displayed.json.state.fit, 'contain');
  assert.equal(displayed.json.state.dim, 80);
  const reset = await call(base, '/reset', { method: 'POST' });
  assert.equal(reset.response.status, 200);
  assert.equal(reset.json.state.wallpaper, null);
  assert.equal((await fetch(`${base}/image/${filename}`)).status, 404);
  assert.equal(root.length > 0, true);
});

test('unknown routes, wrong methods, invalid JSON and missing images return structured errors', async (t) => {
  const { base, logs } = await makeServer(t);
  const missing = await call(base, '/nope');
  assert.equal(missing.response.status, 404);
  assert.equal(missing.json.code, 'not_found');
  const wrong = await call(base, '/state', { method: 'POST', body: '{}' });
  assert.equal(wrong.response.status, 405);
  assert.equal(wrong.json.ok, false);
  const invalid = await call(base, '/upload', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{not json' });
  assert.equal(invalid.response.status, 400);
  assert.equal(invalid.json.ok, false);
  const traversal = await call(base, '/image/..%2Fstate.json');
  assert.ok([400, 404].includes(traversal.response.status));
  assert.equal(traversal.json.ok, false);
  const missingImage = await call(base, '/image/wl-missing.png');
  assert.equal(missingImage.response.status, 404);
  assert.equal(missingImage.json.ok, false);
  assert.ok(logs.length >= 1);
});

test('built-in and custom generation endpoints update state without leaking secrets', async (t) => {
  const secret = 'sk-route-test-secret-448811';
  const upstream = async (url, init = {}) => {
    if (String(url).startsWith('https://image.pollinations.ai/')) return new Response(PNG, { status: 200, headers: { 'content-type': 'image/png' } });
    if (String(url) === 'https://images.example.test/v1/images/generations') {
      assert.equal(init.headers.authorization, `Bearer ${secret}`);
      return new Response(JSON.stringify({ data: [{ b64_json: PNG.toString('base64') }] }), { status: 200, headers: { 'content-type': 'application/json' } });
    }
    return new Response('not found', { status: 404 });
  };
  const { base, credentials, logs } = await makeServer(t, { fetchImpl: upstream });
  const builtin = await call(base, '/generate', post({ provider: 'builtin', prompt: '雪山湖泊', aspect: 'landscape' }));
  assert.equal(builtin.response.status, 200);
  assert.equal(builtin.json.state.wallpaper.source, 'builtin');
  assert.equal(builtin.json.state.ai.provider, 'builtin');

  const configured = await call(base, '/ai-config', post({ baseUrl: 'https://images.example.test/v1', model: 'gpt-image-1', apiKey: secret, saveKey: true }));
  assert.equal(configured.response.status, 200);
  assert.equal(configured.json.state.ai.hasKey, true);
  assert.equal(configured.text.includes(secret), false);
  assert.equal(credentials.records.get('dsh-wallpaper/custom').key, secret);

  const generated = await call(base, '/generate', post({ provider: 'custom', prompt: 'minimal wallpaper', aspect: 'square' }));
  assert.equal(generated.response.status, 200);
  assert.equal(generated.json.state.wallpaper.source, 'custom');
  assert.equal(generated.json.state.ai.provider, 'custom');
  assert.equal(generated.text.includes(secret), false);

  const cleared = await call(base, '/ai-config/clear-key', { method: 'POST' });
  assert.equal(cleared.response.status, 200);
  assert.equal(cleared.json.state.ai.hasKey, false);
  assert.equal(credentials.records.has('dsh-wallpaper/custom'), false);

  const failed = await call(base, '/generate', post({ provider: 'custom', prompt: 'city' }));
  assert.equal(failed.response.status, 400, failed.text);
  assert.match(failed.json.error, /API Key/);
  assert.equal(logs.join('\n').includes(secret), false);
});

test('upstream errors are mapped to 502 and logged without the API key', async (t) => {
  const secret = 'sk-route-echoed-secret-778899';
  const fetchImpl = async (url) => {
    if (String(url).includes('images.example.test')) return new Response(JSON.stringify({ error: { message: `bad credentials ${secret}` } }), { status: 401, headers: { 'content-type': 'application/json' } });
    return new Response('down', { status: 503 });
  };
  const { base, logs } = await makeServer(t, { fetchImpl });
  const configured = await call(base, '/ai-config', post({ baseUrl: 'https://images.example.test/v1', model: 'm', apiKey: secret }));
  assert.equal(configured.response.status, 200);
  const failed = await call(base, '/generate', post({ provider: 'custom', prompt: 'city' }));
  assert.equal(failed.response.status, 502);
  assert.equal(failed.json.ok, false);
  assert.equal(failed.json.error.includes(secret), false);
  assert.equal(logs.join('\n').includes(secret), false);
  const builtinFailed = await call(base, '/generate', post({ provider: 'builtin', prompt: 'city' }));
  assert.equal(builtinFailed.response.status, 502);
  assert.equal(builtinFailed.json.ok, false);
});
