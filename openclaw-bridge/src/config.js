// config.js - membaca konfigurasi dari environment (.env).
'use strict';

const { assertDistinctTokens } = require('./security');

const SUPPORTED_PROVIDERS = new Set(['mock', 'openai', 'anthropic']);
const DEFAULT_BASE_URLS = {
  openai: 'https://api.openai.com/v1',
  anthropic: 'https://api.anthropic.com/v1',
};

function readString(env, key, fallback = '') {
  const value = env[key];
  return typeof value === 'string' ? value.trim() : fallback;
}

function readInt(env, key, fallback, min, max) {
  const raw = readString(env, key);
  if (raw === '') {
    return fallback;
  }
  const value = Number(raw);
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new Error(`${key} harus integer ${min}..${max}`);
  }
  return value;
}

function loadConfig(env = process.env) {
  const rawProvider = readString(env, 'LLM_PROVIDER', 'mock').toLowerCase() || 'mock';
  const provider = rawProvider === 'openai-compatible' ? 'openai' : rawProvider;
  if (!SUPPORTED_PROVIDERS.has(provider)) {
    throw new Error(`LLM_PROVIDER tidak didukung: ${provider}`);
  }

  const apiKey = readString(env, 'LLM_API_KEY');
  const model = readString(env, 'LLM_MODEL') || (provider === 'mock' ? 'mock' : '');
  const configuredBaseUrl = readString(env, 'LLM_BASE_URL').replace(/\/+$/, '');
  const baseUrl = configuredBaseUrl || DEFAULT_BASE_URLS[provider] || '';

  if (provider !== 'mock' && !apiKey) {
    throw new Error(`LLM_API_KEY wajib untuk LLM_PROVIDER=${provider}`);
  }
  if (provider !== 'mock' && !model) {
    throw new Error(`LLM_MODEL wajib untuk LLM_PROVIDER=${provider}`);
  }

  const bridgeToken = readString(env, 'BRIDGE_TOKEN');
  const esp32Token = readString(env, 'ESP32_TOKEN');
  assertDistinctTokens(bridgeToken, esp32Token);

  const config = {
    port: readInt(env, 'PORT', 3000, 1, 65535),
    bridgeToken,
    corsOrigin: readString(env, 'CORS_ORIGIN', '*') || '*',
    bodyLimitBytes: readInt(env, 'BRIDGE_BODY_LIMIT_BYTES', 16384, 1024, 1048576),
    maxPromptChars: readInt(env, 'BRIDGE_MAX_PROMPT_CHARS', 4000, 1, 16000),
    maxActions: readInt(env, 'BRIDGE_MAX_ACTIONS', 10, 1, 10),
    maxReplyChars: readInt(env, 'BRIDGE_MAX_REPLY_CHARS', 2000, 100, 5000),
    maxHistoryMessages: readInt(env, 'BRIDGE_MAX_HISTORY_MESSAGES', 6, 0, 20),
    maxHistoryChars: readInt(env, 'BRIDGE_MAX_HISTORY_CHARS', 2000, 0, 8000),
    llm: Object.freeze({
      provider,
      apiKey,
      model,
      baseUrl,
      timeoutMs: readInt(env, 'LLM_TIMEOUT_MS', 20000, 1000, 120000),
    }),
    esp32: Object.freeze({
      baseUrl: readString(env, 'ESP32_BASE_URL', 'http://192.168.4.1'),
      token: esp32Token,
    }),
  };

  return Object.freeze(config);
}

module.exports = {
  DEFAULT_BASE_URLS,
  SUPPORTED_PROVIDERS,
  loadConfig,
};
