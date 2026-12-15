'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { loadConfig } = require('../src/config');

test('default memakai provider mock tanpa API key', () => {
  const config = loadConfig({});
  assert.equal(config.port, 3000);
  assert.equal(config.bridgeToken, '');
  assert.equal(config.maxActions, 10);
  assert.equal(config.llm.provider, 'mock');
  assert.equal(config.llm.model, 'mock');
  assert.equal(config.llm.apiKey, '');
  assert.equal(config.llm.baseUrl, '');
  assert.equal(config.stt.provider, 'openai');
  assert.equal(config.stt.enabled, false);
  assert.equal(config.stt.model, 'whisper-1');
  assert.equal(config.stt.baseUrl, 'https://api.openai.com/v1');
  assert.equal(config.audioLimitBytes, 4000000);
});

test('provider nyata wajib punya API key dan model', () => {
  assert.throws(
    () => loadConfig({ LLM_PROVIDER: 'openai' }),
    /LLM_API_KEY/,
  );
  assert.throws(
    () => loadConfig({ LLM_PROVIDER: 'openai', LLM_API_KEY: 'k' }),
    /LLM_MODEL/,
  );
});

test('provider nyata memakai base URL default dan membuang trailing slash', () => {
  const openai = loadConfig({
    LLM_PROVIDER: 'openai',
    LLM_API_KEY: 'k',
    LLM_MODEL: 'm',
  });
  assert.equal(openai.llm.provider, 'openai');
  assert.equal(openai.llm.baseUrl, 'https://api.openai.com/v1');

  const anthropic = loadConfig({
    LLM_PROVIDER: 'anthropic',
    LLM_API_KEY: 'k',
    LLM_MODEL: 'm',
  });
  assert.equal(anthropic.llm.provider, 'anthropic');
  assert.equal(anthropic.llm.baseUrl, 'https://api.anthropic.com/v1');

  const custom = loadConfig({
    LLM_PROVIDER: 'openai',
    LLM_API_KEY: 'k',
    LLM_MODEL: 'm',
    LLM_BASE_URL: 'https://example.com/v1/',
  });
  assert.equal(custom.llm.baseUrl, 'https://example.com/v1');
});

test('alias openai-compatible dinormalisasi', () => {
  const config = loadConfig({
    LLM_PROVIDER: 'openai-compatible',
    LLM_API_KEY: 'k',
    LLM_MODEL: 'm',
    LLM_BASE_URL: 'https://example.com/v1',
  });
  assert.equal(config.llm.provider, 'openai');
});

test('BRIDGE_TOKEN tidak boleh sama dengan ESP32_TOKEN', () => {
  assert.throws(
    () => loadConfig({ BRIDGE_TOKEN: 'sama', ESP32_TOKEN: 'sama' }),
    /berbeda/,
  );
  assert.doesNotThrow(
    () => loadConfig({ BRIDGE_TOKEN: 'bridge', ESP32_TOKEN: 'esp32' }),
  );
});

test('nilai integer invalid ditolak', () => {
  assert.throws(() => loadConfig({ PORT: 'abc' }), /PORT/);
  assert.throws(() => loadConfig({ PORT: '70000' }), /PORT/);
  assert.throws(() => loadConfig({ BRIDGE_MAX_ACTIONS: '11' }), /BRIDGE_MAX_ACTIONS/);
});
