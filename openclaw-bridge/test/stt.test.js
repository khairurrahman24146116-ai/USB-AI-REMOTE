'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');

const { createApp } = require('../src/app');
const { createSttClient } = require('../src/stt_client');

const baseConfig = {
  port: 0,
  bridgeToken: 'bridge-test-token',
  corsOrigin: '*',
  bodyLimitBytes: 1024,
  maxPromptChars: 500,
  maxActions: 10,
  maxReplyChars: 2000,
  maxHistoryMessages: 6,
  maxHistoryChars: 2000,
  audioLimitBytes: 500000,
  llm: { provider: 'mock', apiKey: '', model: 'mock', baseUrl: '', timeoutMs: 1000 },
  stt: { enabled: false, provider: 'openai', apiKey: '', model: 'whisper-1', baseUrl: 'https://api.openai.com/v1', language: 'id', timeoutMs: 1000 },
  esp32: { baseUrl: 'http://192.168.4.1', token: 'esp32-test-token' },
};

async function startServer(app) {
  const server = app.listen(0);
  await once(server, 'listening');
  return { server, baseUrl: `http://127.0.0.1:${server.address().port}` };
}
function closeServer(server) {
  return new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
}

test('/api/voice mengembalikan stt_not_configured saat STT mati', async () => {
  const { server, baseUrl } = await startServer(createApp({ config: baseConfig }));
  try {
    const response = await fetch(`${baseUrl}/api/voice`, {
      method: 'POST',
      headers: { authorization: 'Bearer bridge-test-token', 'content-type': 'audio/webm' },
      body: Buffer.from('fake-audio'),
    });
    assert.equal(response.status, 503);
    assert.deepEqual(await response.json(), { error: 'stt_not_configured' });
  } finally {
    await closeServer(server);
  }
});

test('/api/voice transkripsi lalu chat mengembalikan transcript/reply/actions', async () => {
  const stt = { enabled: true, provider: 'mock-stt', transcribe: async () => 'buka notepad' };
  const llm = { provider: 'mock', isMock: true, chat: async (prompt) => JSON.stringify({ reply: `Menjalankan: ${prompt}`, actions: [{ cmd: 'key', key: 'ENTER' }] }) };
  const { server, baseUrl } = await startServer(createApp({ config: baseConfig, stt, llm }));
  try {
    const response = await fetch(`${baseUrl}/api/voice`, {
      method: 'POST',
      headers: { authorization: 'Bearer bridge-test-token', 'content-type': 'audio/webm' },
      body: Buffer.from('fake-audio'),
    });
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), {
      transcript: 'buka notepad',
      reply: 'Menjalankan: buka notepad',
      actions: [{ cmd: 'key', key: 'ENTER' }],
    });
  } finally {
    await closeServer(server);
  }
});

test('/api/voice menolak token salah', async () => {
  const stt = { enabled: true, provider: 'mock-stt', transcribe: async () => 'x' };
  const { server, baseUrl } = await startServer(createApp({ config: baseConfig, stt }));
  try {
    const response = await fetch(`${baseUrl}/api/voice`, {
      method: 'POST',
      headers: { authorization: 'Bearer salah', 'content-type': 'audio/webm' },
      body: Buffer.from('fake-audio'),
    });
    assert.equal(response.status, 401);
    assert.deepEqual(await response.json(), { error: 'unauthorized' });
  } finally {
    await closeServer(server);
  }
});

test('createSttClient memanggil endpoint /audio/transcriptions', async () => {
  const seen = {};
  const client = createSttClient({
    enabled: true,
    provider: 'openai',
    apiKey: 'test-key',
    model: 'whisper-1',
    baseUrl: 'http://127.0.0.1',
    language: 'id',
    timeoutMs: 1000,
  }, {
    fetchImpl: async (url, options) => {
      seen.url = url;
      seen.auth = options.headers.authorization;
      seen.body = options.body;
      return new Response(JSON.stringify({ text: 'halo dunia' }), { status: 200, headers: { 'content-type': 'application/json' } });
    },
  });
  const text = await client.transcribe(Buffer.from('abc'), 'audio/webm;codecs=opus');
  assert.equal(text, 'halo dunia');
  assert.equal(seen.url, 'http://127.0.0.1/audio/transcriptions');
  assert.equal(seen.auth, 'Bearer test-key');
  assert.equal(seen.body instanceof FormData, true);
  assert.equal(seen.body.get('model'), 'whisper-1');
  assert.equal(seen.body.get('language'), 'id');
  const file = seen.body.get('file');
  assert.equal(file.name, 'voice.webm');
});
