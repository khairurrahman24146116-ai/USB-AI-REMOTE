'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { createLlmClient, mockChat } = require('../src/llm_client');
const { parseLlmResponse } = require('../src/command_parser');
const { buildSystemPrompt } = require('../src/system_prompt');
const { RAW } = require('../src/whitelist');

function mockClient() {
  return createLlmClient({
    provider: 'mock',
    model: 'mock',
    apiKey: '',
    baseUrl: '',
    timeoutMs: 1000,
  });
}

function parseMock(prompt) {
  return parseLlmResponse(mockChat(prompt));
}

test('client mock tidak memakai network', () => {
  const client = mockClient();
  assert.equal(client.provider, 'mock');
  assert.equal(client.isMock, true);
});

test('mock memetakan media volume', () => {
  const result = parseMock('volume naik');
  assert.equal(result.ok, true);
  assert.deepEqual(result.actions, [{ cmd: 'media', key: 'VOL_UP' }]);
});

test('mock memetakan notepad menjadi combo, type, enter', () => {
  const result = parseMock('buka notepad');
  assert.deepEqual(result.actions, [
    { cmd: 'combo', keys: ['GUI', 'R'] },
    { cmd: 'type', text: 'notepad' },
    { cmd: 'key', key: 'ENTER' },
  ]);
});

test('mock memetakan ketik, tekan, combo, klik, dan scroll', () => {
  assert.deepEqual(parseMock('ketik halo dunia').actions, [
    { cmd: 'type', text: 'halo dunia' },
  ]);
  assert.deepEqual(parseMock('tekan enter').actions, [
    { cmd: 'key', key: 'ENTER' },
  ]);
  assert.deepEqual(parseMock('combo ctrl c').actions, [
    { cmd: 'combo', keys: ['CTRL', 'C'] },
  ]);
  assert.deepEqual(parseMock('klik kanan').actions, [
    { cmd: 'mouse_click', button: 'right' },
  ]);
  assert.deepEqual(parseMock('scroll bawah').actions, [
    { cmd: 'mouse_scroll', amount: -3 },
  ]);
});

test('mock menolak teks non-ASCII tanpa mengirim aksi', () => {
  const result = parseMock('ketik héllo');
  assert.deepEqual(result.actions, []);
  assert.match(result.reply, /non-ASCII/);
});

test('mock tidak mengenali perintah asing', () => {
  const result = parseMock('lakukan sesuatu yang tidak ada');
  assert.deepEqual(result.actions, []);
  assert.match(result.reply, /MOCK/);
});

test('system prompt memuat seluruh whitelist dan field media yang benar', () => {
  const prompt = buildSystemPrompt();
  for (const command of RAW.commands) {
    assert.ok(prompt.includes(command), `cmd ${command} tidak ada di prompt`);
  }
  for (const media of RAW.media) {
    assert.ok(prompt.includes(media), `media ${media} tidak ada di prompt`);
  }
  assert.ok(prompt.includes('Field media adalah "key"'));
  assert.ok(prompt.includes('Maksimal 10 aksi'));
});

test('system prompt memakai key ENTER dan melarang newline di type', () => {
  const prompt = buildSystemPrompt();
  assert.ok(prompt.includes('{"cmd":"key","key":"ENTER"}'));
  assert.match(prompt, /JANGAN menulis "\\n" atau newline di dalam "text"/);
  assert.match(prompt, /Jangan gunakan emoji, karakter non-ASCII, atau newline/);
});
