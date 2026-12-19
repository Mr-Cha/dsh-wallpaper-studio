import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_UPLOAD_BYTES,
  MAX_PROMPT_CHARS,
  validatePrompt,
  detectImageType,
  sanitiseDisplay,
  parseDataImage,
  pollinationsUrl,
  redactText,
  normaliseBaseUrl,
} from '../lib/core.js';

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46]);
const WEBP = Buffer.from('RIFF\x18\x00\x00\x00WEBPVP8 ', 'binary');

test('validatePrompt trims and rejects empty or oversized prompts', () => {
  assert.deepEqual(validatePrompt('  雨后的江南水乡  '), { ok: true, value: '雨后的江南水乡' });
  assert.equal(validatePrompt('   ').ok, false);
  assert.equal(validatePrompt(null).ok, false);
  assert.equal(validatePrompt('x'.repeat(MAX_PROMPT_CHARS + 1)).ok, false);
  assert.equal(validatePrompt('x'.repeat(MAX_PROMPT_CHARS)).ok, true);
});

test('detectImageType recognises real PNG, JPEG and WebP signatures only', () => {
  assert.equal(detectImageType(PNG), 'image/png');
  assert.equal(detectImageType(JPEG), 'image/jpeg');
  assert.equal(detectImageType(WEBP), 'image/webp');
  assert.equal(detectImageType(Buffer.from('<svg></svg>')), null);
  assert.equal(detectImageType(Buffer.from('GIF89a')), null);
  assert.equal(detectImageType(new Uint8Array(0)), null);
});

test('MAX_UPLOAD_BYTES is 20 MiB', () => {
  assert.equal(MAX_UPLOAD_BYTES, 20 * 1024 * 1024);
});

test('sanitiseDisplay clamps dim and keeps valid values', () => {
  const previous = { fit: 'contain', dim: 25 };
  assert.deepEqual(sanitiseDisplay({ fit: 'cover', dim: 80 }, previous), { fit: 'cover', dim: 80 });
  assert.deepEqual(sanitiseDisplay({ dim: 120 }, previous), { fit: 'contain', dim: 80 });
  assert.deepEqual(sanitiseDisplay({ dim: -5 }, previous), { fit: 'contain', dim: 0 });
  assert.deepEqual(sanitiseDisplay({ fit: 'stretch', dim: 'oops' }, previous), previous);
  assert.deepEqual(sanitiseDisplay(null), { fit: 'cover', dim: 0 });
  assert.deepEqual(sanitiseDisplay({ dim: 33.6 }, previous), { fit: 'contain', dim: 34 });
});

test('parseDataImage decodes a base64 data URL and rejects mismatched or unsupported payloads', () => {
  const parsed = parseDataImage(`data:image/png;base64,${PNG.toString('base64')}`);
  assert.equal(parsed.mime, 'image/png');
  assert.deepEqual(parsed.bytes, PNG);
  const raw = parseDataImage(new Uint8Array(JPEG));
  assert.equal(raw.mime, 'image/jpeg');
  assert.equal(detectImageType(raw.bytes), 'image/jpeg');
  assert.throws(() => parseDataImage('data:image/jpeg;base64,' + PNG.toString('base64')), /不匹配|格式/);
  assert.throws(() => parseDataImage('data:image/gif;base64,R0lGODlh'), /仅支持|格式/);
  assert.throws(() => parseDataImage('data:text/html;base64,PHNjcmlwdD4='), /仅支持|格式/);
  assert.throws(() => parseDataImage('not-an-image'), /无效|格式/);
  assert.throws(() => parseDataImage('data:image/png;base64,%%%'), /无效|格式/);
});

test('pollinationsUrl builds an encoded HTTPS URL with clamped dimensions and a fixed seed', () => {
  const one = pollinationsUrl({ prompt: 'a moon 湖 & tree', width: 1920, height: 4000, seed: 42 });
  const two = pollinationsUrl({ prompt: 'a moon 湖 & tree', width: 1920, height: 4000, seed: 42, model: 'flux' });
  assert.notEqual(one, two);
  const url = new URL(one);
  assert.equal(url.protocol, 'https:');
  assert.equal(url.hostname, 'image.pollinations.ai');
  assert.equal(url.pathname, '/prompt/a%20moon%20%E6%B9%96%20%26%20tree');
  assert.equal(url.searchParams.get('width'), '1920');
  assert.equal(url.searchParams.get('height'), '2048');
  assert.equal(url.searchParams.get('seed'), '42');
  assert.equal(url.searchParams.get('model'), 'sana');
  assert.equal(new URL(two).searchParams.get('model'), 'flux');
  assert.equal(url.searchParams.has('nologo'), true);
  assert.equal(new URL(pollinationsUrl({ prompt: 'x', width: 1, height: 1 })).searchParams.get('width'), '512');
  assert.equal(new URL(pollinationsUrl({ prompt: 'x', width: 1, height: 1 })).searchParams.get('height'), '512');
  assert.match(new URL(pollinationsUrl({ prompt: 'x' })).searchParams.get('seed'), /^\d+$/);
  assert.equal(new URL(pollinationsUrl({ prompt: 'x', model: 'bad model' })).searchParams.get('model'), 'sana');
  assert.throws(() => pollinationsUrl({ prompt: '   ' }), /提示词/);
});

test('redactText never lets a configured key leak', () => {
  const key = 'sk-test-super-secret-123456789';
  const out = redactText(`upstream rejected key ${key} (Authorization: Bearer ${key})`, [key, 'short']);
  assert.equal(out.includes(key), false);
  assert.match(out, /REDACTED/);
  assert.equal(redactText('safe message', [key]), 'safe message');
});

test('normaliseBaseUrl accepts OpenAI-compatible http(s) endpoints and rejects unsafe forms', () => {
  assert.equal(normaliseBaseUrl('https://api.openai.com/v1/'), 'https://api.openai.com/v1/images/generations');
  assert.equal(normaliseBaseUrl('https://example.test/openai/v1/images/generations'), 'https://example.test/openai/v1/images/generations');
  assert.equal(normaliseBaseUrl('http://127.0.0.1:8080/v1'), 'http://127.0.0.1:8080/v1/images/generations');
  assert.throws(() => normaliseBaseUrl('file:///etc/passwd'), /http/);
  assert.throws(() => normaliseBaseUrl('https://user:pass@example.test/v1'), /不能包含|地址/);
  assert.throws(() => normaliseBaseUrl('not a url'), /地址/);
  assert.throws(() => normaliseBaseUrl(''), /地址/);
});
