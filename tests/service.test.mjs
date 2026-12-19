import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile, readdir, writeFile, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { WallpaperService } from '../lib/service.js';
import { MAX_UPLOAD_BYTES } from '../lib/core.js';

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64');
const WEBP = Buffer.from('UklGRhoAAABXRUJQVlA4TA0AAAAvAAAAEAcQERGIiP4HAA==', 'base64');

function fakeCredentials() {
  const records = new Map();
  return {
    records,
    async readRecord(key) { return records.get(String(key)); },
    async modifyRecord(key, mutate) {
      const next = await mutate(records.get(String(key)));
      if (next !== undefined) records.set(String(key), next);
      return records.get(String(key));
    },
    async deleteRecord(key) { records.delete(String(key)); },
    async describeRecord(key) { return { configured: records.has(String(key)), kind: records.get(String(key))?.kind, writable: true }; },
  };
}

async function tempService(t, options = {}) {
  const root = await mkdtemp(path.join(tmpdir(), 'dsh-wallpaper-test-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const credentials = options.credentials ?? fakeCredentials();
  const service = new WallpaperService({ root, credentials, fetchImpl: options.fetchImpl });
  await service.init();
  return { root, credentials, service };
}

test('defaults are stable and init creates private directories', async (t) => {
  const { root, service } = await tempService(t);
  const state = await service.getState();
  assert.equal(state.wallpaper, null);
  assert.equal(state.fit, 'cover');
  assert.equal(state.dim, 0);
  assert.equal(state.ai.hasKey, false);
  assert.equal(state.ai.provider, 'builtin');
  const entries = await readdir(root);
  assert.ok(entries.includes('assets'));
});

test('uploaded PNG persists across restart without embedding image bytes in state', async (t) => {
  const { root, credentials, service } = await tempService(t);
  const state = await service.saveImage(PNG, { kind: 'upload', source: 'local', filename: 'my-photo.png' });
  assert.equal(state.wallpaper.kind, 'upload');
  assert.equal(state.wallpaper.source, 'local');
  assert.match(state.wallpaper.filename, /^wl-[a-z0-9-]+\.png$/);
  const asset = await service.readAsset(state.wallpaper.filename);
  assert.equal(asset.contentType, 'image/png');
  assert.deepEqual(asset.bytes, PNG);
  const disk = await readFile(path.join(root, 'state.json'), 'utf8');
  assert.equal(disk.includes(PNG.toString('base64').slice(10, 30)), false);
  assert.equal(disk.includes('apiKey'), false);

  const restarted = new WallpaperService({ root, credentials });
  await restarted.init();
  const after = await restarted.getState();
  assert.deepEqual(after.wallpaper, state.wallpaper);
});

test('upload validation rejects disguised payloads and files above 20 MiB', async (t) => {
  const { service } = await tempService(t);
  await assert.rejects(() => service.saveImage(Buffer.from('<svg></svg>'), { kind: 'upload', source: 'local' }), /格式|无效/);
  const huge = Buffer.alloc(MAX_UPLOAD_BYTES + 1);
  PNG.copy(huge);
  await assert.rejects(() => service.saveImage(huge, { kind: 'upload', source: 'local' }), /20/);
  assert.equal((await service.getState()).wallpaper, null);
});

test('display preferences clamp values and reset removes the active asset', async (t) => {
  const { root, service } = await tempService(t);
  const saved = await service.saveImage(PNG, { kind: 'upload', source: 'local' });
  const file = path.join(root, 'assets', saved.wallpaper.filename);
  assert.deepEqual((await service.updateDisplay({ fit: 'contain', dim: 150 })).dim, 80);
  assert.equal((await service.getState()).fit, 'contain');
  assert.deepEqual((await service.updateDisplay({ fit: 'stretch', dim: -4 })).dim, 0);
  assert.equal((await service.getState()).fit, 'contain');
  const reset = await service.reset();
  assert.equal(reset.wallpaper, null);
  await assert.rejects(() => readFile(file));
  assert.equal((await service.getState()).wallpaper, null);
});

test('readAsset accepts only whitelisted files inside assets', async (t) => {
  const { root, service } = await tempService(t);
  const saved = await service.saveImage(PNG, { kind: 'upload', source: 'local' });
  await writeFile(path.join(root, 'state.json'), '{"keep":true}');
  for (const bad of ['../state.json', '..\\state.json', 'state.json', 'WL.PNG', 'wl-a.svg', '', null]) {
    await assert.rejects(() => service.readAsset(bad), /图片|无效|非法|不存在/);
  }
  await assert.rejects(() => service.readAsset('wl-missing.png'), /不存在|读取/);
  assert.equal(saved.wallpaper.filename.endsWith('.png'), true);
});

test('init tolerates corrupt state and stale wallpaper references', async (t) => {
  const root = await mkdtemp(path.join(tmpdir(), 'dsh-wallpaper-test-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await writeFile(path.join(root, 'state.json'), '{broken json');
  const service = new WallpaperService({ root, credentials: fakeCredentials() });
  await service.init();
  assert.equal((await service.getState()).wallpaper, null);
  await writeFile(path.join(root, 'state.json'), JSON.stringify({ wallpaper: { id: 'gone', filename: 'wl-gone.png', kind: 'upload', source: 'local' }, fit: 'contain', dim: 33, ai: { provider: 'builtin' } }));
  const second = new WallpaperService({ root, credentials: fakeCredentials() });
  await second.init();
  const state = await second.getState();
  assert.equal(state.wallpaper, null);
  assert.equal(state.fit, 'contain');
  assert.equal(state.dim, 33);
});

test('built-in generation calls Pollinations and saves the returned image', async (t) => {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url: String(url), init });
    return new Response(PNG, { status: 200, headers: { 'content-type': 'image/png' } });
  };
  const { service } = await tempService(t, { fetchImpl });
  const state = await service.generate({ provider: 'builtin', prompt: '月下竹林', aspect: 'landscape' });
  assert.equal(calls.length, 1);
  const called = new URL(calls[0].url);
  assert.equal(called.hostname, 'image.pollinations.ai');
  assert.equal(called.searchParams.get('width'), '1344');
  assert.equal(called.searchParams.get('height'), '768');
  assert.equal(called.searchParams.get('model'), 'sana');
  assert.equal(state.wallpaper.kind, 'ai');
  assert.equal(state.wallpaper.source, 'builtin');
  assert.match(state.wallpaper.filename, /\.png$/);
  assert.deepEqual((await service.readAsset(state.wallpaper.filename)).bytes, PNG);
  assert.equal(state.ai.hasKey, false);
});

test('built-in generation reports upstream failures without saving', async (t) => {
  const fetchImpl = async () => new Response('service unavailable', { status: 503 });
  const { service } = await tempService(t, { fetchImpl });
  await assert.rejects(() => service.generate({ provider: 'builtin', prompt: 'mountains' }), /503|失败|不可用/);
  assert.equal((await service.getState()).wallpaper, null);
});

test('built-in generation explains the free-tier cooldown using Retry-After', async (t) => {
  let calls = 0;
  const fetchImpl = async () => {
    calls += 1;
    return new Response(JSON.stringify({ status: 402, error: { code: 'FREE_LIMIT', message: 'Free limit reached: 1 image every 45 seconds per network. Retry after 36s.' } }), {
      status: 402,
      headers: { 'content-type': 'application/json', 'retry-after': '36' },
    });
  };
  const { service } = await tempService(t, { fetchImpl });
  await assert.rejects(() => service.generate({ provider: 'builtin', prompt: 'mountains' }), (error) => {
    assert.match(error.message, /内置生成服务/);
    assert.match(error.message, /每 45 秒限生成 1 张/);
    assert.match(error.message, /约 36 秒后重试/);
    assert.match(error.message, /自定义接口/);
    return true;
  });
  assert.equal(calls, 1);
  assert.equal((await service.getState()).wallpaper, null);
});

test('built-in rate limit without Retry-After falls back to the 45 second window', async (t) => {
  const fetchImpl = async () => new Response('{"error":"too many requests"}', { status: 429, headers: { 'content-type': 'application/json' } });
  const { service } = await tempService(t, { fetchImpl });
  await assert.rejects(() => service.generate({ provider: 'builtin', prompt: 'mountains' }), (error) => {
    assert.match(error.message, /每 45 秒限生成 1 张/);
    assert.match(error.message, /约 45 秒后重试/);
    assert.doesNotMatch(error.message, /undefined|NaN/);
    return true;
  });
  assert.equal((await service.getState()).wallpaper, null);
});

test('custom endpoint stores key only in credentials and parses b64_json', async (t) => {
  const calls = [];
  const secret = 'sk-custom-super-secret-123456';
  const fetchImpl = async (url, init) => {
    calls.push({ url: String(url), init });
    return new Response(JSON.stringify({ data: [{ b64_json: PNG.toString('base64') }] }), { status: 200, headers: { 'content-type': 'application/json' } });
  };
  const { root, credentials, service } = await tempService(t, { fetchImpl });
  const configured = await service.saveCustomConfig({ baseUrl: 'https://images.example.test/v1/', model: 'gpt-image-1', apiKey: secret, saveKey: true });
  assert.equal(configured.ai.hasKey, true);
  assert.equal(configured.ai.baseUrl, 'https://images.example.test/v1/images/generations');
  assert.equal(configured.ai.model, 'gpt-image-1');
  assert.equal(JSON.stringify(configured).includes(secret), false);
  assert.equal((await readFile(path.join(root, 'state.json'), 'utf8')).includes(secret), false);
  assert.equal(credentials.records.get('dsh-wallpaper/custom').key, secret);

  const state = await service.generate({ provider: 'custom', prompt: 'a quiet lake', aspect: 'landscape' });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://images.example.test/v1/images/generations');
  assert.equal(calls[0].init.method, 'POST');
  assert.equal(calls[0].init.headers.authorization, `Bearer ${secret}`);
  const sent = JSON.parse(calls[0].init.body);
  assert.equal(sent.model, 'gpt-image-1');
  assert.equal(sent.prompt, 'a quiet lake');
  assert.equal(sent.size, '1536x1024');
  assert.equal(sent.response_format, 'b64_json');
  assert.equal(state.wallpaper.source, 'custom');
  assert.deepEqual((await service.readAsset(state.wallpaper.filename)).bytes, PNG);
});

test('custom endpoint accepts a remote image URL and WebP output', async (t) => {
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    calls.push({ url: String(url), init });
    if ((init.method ?? 'GET') === 'POST') {
      return new Response(JSON.stringify({ data: [{ url: 'https://cdn.example.test/result.webp' }] }), { status: 200, headers: { 'content-type': 'application/json' } });
    }
    return new Response(WEBP, { status: 200, headers: { 'content-type': 'image/webp' } });
  };
  const { service } = await tempService(t, { fetchImpl });
  const state = await service.generate({ provider: 'custom', prompt: 'forest', baseUrl: 'https://api.example.test/v1', model: 'img-model', apiKey: 'sk-once-only-12345', saveKey: false });
  assert.equal(calls.length, 2);
  assert.equal(calls[0].init.headers.authorization, 'Bearer sk-once-only-12345');
  assert.equal(calls[1].url, 'https://cdn.example.test/result.webp');
  assert.equal(calls[1].init.headers?.authorization, undefined);
  assert.equal(state.wallpaper.kind, 'ai');
  assert.equal(state.wallpaper.source, 'custom');
  assert.match(state.wallpaper.filename, /\.webp$/);
  assert.equal(state.ai.hasKey, false);
  assert.equal(state.ai.baseUrl, 'https://api.example.test/v1/images/generations');
  assert.equal(state.ai.model, 'img-model');
  assert.deepEqual((await service.readAsset(state.wallpaper.filename)).bytes, WEBP);
});

test('custom generation without a key fails before any network call', async (t) => {
  let called = 0;
  const { service } = await tempService(t, { fetchImpl: async () => { called++; return new Response('{}'); } });
  await assert.rejects(() => service.generate({ provider: 'custom', prompt: 'lake' }), /API Key/);
  assert.equal(called, 0);
});

test('upstream error text is scrubbed of the API key', async (t) => {
  const secret = 'sk-leaked-by-upstream-987654';
  const fetchImpl = async () => new Response(JSON.stringify({ error: { message: `invalid key ${secret}` } }), { status: 401, headers: { 'content-type': 'application/json' } });
  const { service } = await tempService(t, { fetchImpl });
  let error;
  try {
    await service.generate({ provider: 'custom', prompt: 'lake', baseUrl: 'https://api.example.test/v1', model: 'gpt-image-1', apiKey: secret, saveKey: false });
  } catch (caught) { error = caught; }
  assert.ok(error);
  assert.equal(error.message.includes(secret), false);
  assert.match(error.message, /401|失败|拒绝/);
  assert.equal((await service.getState()).wallpaper, null);
});

test('removing a stored key flips hasKey without touching endpoint settings', async (t) => {
  const { service, credentials } = await tempService(t);
  await service.saveCustomConfig({ baseUrl: 'https://api.example.test/v1', model: 'gpt-image-1', apiKey: 'sk-long-enough-secret', saveKey: true });
  assert.equal((await service.getState()).ai.hasKey, true);
  const cleared = await service.clearCustomKey();
  assert.equal(cleared.ai.hasKey, false);
  assert.equal(cleared.ai.model, 'gpt-image-1');
  assert.equal(credentials.records.size, 0);
});

test('concurrent uploads are serialized and only the latest stays active', async (t) => {
  const { root, service } = await tempService(t);
  const states = await Promise.all([service.saveImage(PNG, { kind: 'upload', source: 'local' }), service.saveImage(PNG, { kind: 'upload', source: 'local' }), service.saveImage(PNG, { kind: 'upload', source: 'local' })]);
  const final = await service.getState();
  assert.ok(states.every((state) => state.wallpaper));
  assert.equal(final.wallpaper.filename, states[2].wallpaper.filename);
  const assets = (await readdir(path.join(root, 'assets'))).filter((name) => name.startsWith('wl-'));
  assert.equal(assets.length, 1);
  assert.equal(assets[0], final.wallpaper.filename);
});
