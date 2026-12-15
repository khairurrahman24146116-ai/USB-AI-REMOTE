// llm_client.js - klien LLM provider-agnostik.
// Provider "mock" dipakai jika tidak ada API key; tidak ada network call.
'use strict';

const { buildSystemPrompt } = require('./system_prompt');
const { KEYS, LIMITS } = require('./whitelist');

const ASCII_TYPE_RE = /^[\x20-\x7E\r\n\t]+$/;

function joinEndpoint(baseUrl, path) {
  const base = String(baseUrl ?? '').replace(/\/+$/, '');
  return `${base}${path}`;
}

function truncateText(text, max) {
  const value = String(text ?? '').trim();
  return value.length > max ? `${value.slice(0, max)}...` : value;
}

function historyMessages(history) {
  if (!Array.isArray(history)) {
    return [];
  }
  return history
    .filter((item) => item
      && (item.role === 'user' || item.role === 'assistant')
      && typeof item.content === 'string'
      && item.content.trim() !== '')
    .map((item) => ({ role: item.role, content: item.content.trim() }));
}

function redactSecret(text, apiKey) {
  let value = String(text ?? '');
  if (apiKey) {
    value = value.split(apiKey).join('[redacted]');
  }
  return value;
}

function extractProviderMessage(bodyText) {
  try {
    const data = JSON.parse(bodyText);
    const candidates = [
      data && data.error && data.error.message,
      data && data.error,
      data && data.message,
      data && data.detail,
    ];
    for (const candidate of candidates) {
      if (typeof candidate === 'string' && candidate.trim() !== '') {
        return candidate.trim();
      }
    }
  } catch {
    // Bukan JSON; pakai teks mentah di bawah.
  }
  return String(bodyText ?? '').trim();
}

function logRequestShape(provider, bodyText) {
  if (typeof bodyText !== 'string') {
    return;
  }
  let body;
  try {
    body = JSON.parse(bodyText);
  } catch {
    console.log(`[llm] request provider=${provider} params=n/a`);
    return;
  }
  const params = Object.keys(body).sort().join(',');
  const model = typeof body.model === 'string' ? body.model : 'n/a';
  const messages = Array.isArray(body.messages) ? body.messages.length : 'n/a';
  console.log(`[llm] request provider=${provider} model=${model} params=${params} messages=${messages}`);
}

class LlmError extends Error {
  constructor(message, { provider = '', status = 0, providerMessage = '' } = {}) {
    super(message);
    this.name = 'LlmError';
    this.provider = provider;
    this.status = status;
    this.providerMessage = providerMessage;
  }
}

function mockChat(prompt) {
  const text = String(prompt ?? '');
  const lower = text.toLowerCase();
  const actions = [];
  let note = '';

  const add = (action) => {
    if (actions.length < LIMITS.maxActions) {
      actions.push(action);
    }
  };

  if (/\b(buka|open)\s+(notepad|notepad\+?)\b/.test(lower) || /\bnotepad\b/.test(lower)) {
    add({ cmd: 'combo', keys: ['GUI', 'R'] });
    add({ cmd: 'type', text: 'notepad' });
    add({ cmd: 'key', key: 'ENTER' });
  }

  if (/\b(volume\s+(up|naik)|naikkan\s+volume|vol(ume)?\s+up)\b/.test(lower)) {
    add({ cmd: 'media', key: 'VOL_UP' });
  }
  if (/\b(volume\s+(down|turun)|turunkan\s+volume|vol(ume)?\s+down)\b/.test(lower)) {
    add({ cmd: 'media', key: 'VOL_DOWN' });
  }
  if (/\b(mute|bisu|senyap)\b/.test(lower)) {
    add({ cmd: 'media', key: 'MUTE' });
  }
  if (/\b(play|pause|jeda|putar)\b/.test(lower)) {
    add({ cmd: 'media', key: 'PLAY_PAUSE' });
  }
  if (/\b(next|berikutnya)\b/.test(lower)) {
    add({ cmd: 'media', key: 'NEXT' });
  }
  if (/\b(prev|previous|sebelumnya)\b/.test(lower)) {
    add({ cmd: 'media', key: 'PREV' });
  }

  const comboMatch = text.match(/\b(?:combo|kombinasi)\s+(.+)$/i);
  if (comboMatch) {
    const names = comboMatch[1]
      .trim()
      .split(/[\s,+]+/)
      .filter(Boolean)
      .map((name) => name.toUpperCase());
    if (names.length >= 1
      && names.length <= LIMITS.maxComboKeys
      && names.every((name) => KEYS.has(name))) {
      add({ cmd: 'combo', keys: names });
    } else {
      note = 'Kombinasi tombol tidak valid.';
    }
  } else {
    const keyMatch = text.match(/\btekan\s+([a-z0-9_]+)\b/i);
    if (keyMatch) {
      const key = keyMatch[1].toUpperCase();
      if (KEYS.has(key)) {
        add({ cmd: 'key', key });
      } else {
        note = `Tombol ${key} tidak ada di whitelist.`;
      }
    }
  }

  const typeMatch = text.match(/\bketik\s+([\s\S]+)$/i);
  if (typeMatch) {
    const typed = typeMatch[1].trim();
    if (typed.length === 0) {
      note = 'Teks kosong.';
    } else if (typed.length > LIMITS.maxTypeChars) {
      note = `Teks melebihi ${LIMITS.maxTypeChars} karakter.`;
    } else if (!ASCII_TYPE_RE.test(typed)) {
      note = 'Teks non-ASCII tidak didukung.';
    } else {
      add({ cmd: 'type', text: typed });
    }
  }

  if (/\b(klik|click)\s+(kiri|left)\b/.test(lower)) {
    add({ cmd: 'mouse_click', button: 'left' });
  }
  if (/\b(klik|click)\s+(kanan|right)\b/.test(lower)) {
    add({ cmd: 'mouse_click', button: 'right' });
  }
  if (/\b(klik|click)\s+(tengah|middle)\b/.test(lower)) {
    add({ cmd: 'mouse_click', button: 'middle' });
  }
  if (/\bscroll\s+(atas|up)\b/.test(lower)) {
    add({ cmd: 'mouse_scroll', amount: 3 });
  }
  if (/\bscroll\s+(bawah|down)\b/.test(lower)) {
    add({ cmd: 'mouse_scroll', amount: -3 });
  }

  let reply;
  if (actions.length > 0) {
    reply = `Mode MOCK: ${actions.length} aksi disiapkan.`;
  } else if (/\b(halo|hai|hello|hi)\b/.test(lower) && !note) {
    reply = 'Halo! Mode MOCK aktif. Coba "volume naik", "buka notepad", "ketik halo", atau "klik kiri".';
  } else {
    reply = 'Mode MOCK: perintah belum dikenali. Coba "volume naik", "buka notepad", "ketik halo", atau "klik kiri".';
  }
  if (note) {
    reply = `${reply} ${note}`.trim();
  }

  return JSON.stringify({ reply, actions });
}

async function requestProviderJson(url, options, provider, timeoutMs, apiKey) {
  logRequestShape(provider, options && options.body);

  let response;
  try {
    response = await fetch(url, {
      ...options,
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch {
    throw new LlmError('Gagal menghubungi penyedia LLM', { provider });
  }

  const body = await response.text();
  if (!response.ok) {
    const providerMessage = truncateText(redactSecret(extractProviderMessage(body), apiKey), 300);
    throw new LlmError(`Penyedia LLM mengembalikan HTTP ${response.status}`, {
      provider,
      status: response.status,
      providerMessage,
    });
  }

  try {
    return JSON.parse(body);
  } catch {
    throw new LlmError('Respons penyedia LLM bukan JSON', { provider });
  }
}

async function openAiChat(config, prompt, history = []) {
  const url = joinEndpoint(config.baseUrl, '/chat/completions');
  const data = await requestProviderJson(url, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${config.apiKey}`,
    },
    body: JSON.stringify({
      model: config.model,
      temperature: 0.2,
      messages: [
        { role: 'system', content: buildSystemPrompt() },
        ...historyMessages(history),
        { role: 'user', content: prompt },
      ],
    }),
  }, 'openai', config.timeoutMs, config.apiKey);

  const content = data && data.choices && data.choices[0]
    ? data.choices[0].message && data.choices[0].message.content
    : null;

  if (typeof content === 'string') {
    return content;
  }
  if (Array.isArray(content)) {
    const joined = content
      .filter((part) => part && part.type === 'text' && typeof part.text === 'string')
      .map((part) => part.text)
      .join('');
    if (joined) {
      return joined;
    }
  }

  throw new LlmError('Respons OpenAI tidak berisi teks', { provider: 'openai' });
}

async function anthropicChat(config, prompt, history = []) {
  const url = joinEndpoint(config.baseUrl, '/messages');
  const data = await requestProviderJson(url, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-api-key': config.apiKey,
      'anthropic-version': '2023-06-01',
    },
    body: JSON.stringify({
      model: config.model,
      max_tokens: 1024,
      temperature: 0.2,
      system: buildSystemPrompt(),
      messages: [
        ...historyMessages(history),
        { role: 'user', content: prompt },
      ],
    }),
  }, 'anthropic', config.timeoutMs, config.apiKey);

  if (data && Array.isArray(data.content)) {
    const joined = data.content
      .filter((part) => part && part.type === 'text' && typeof part.text === 'string')
      .map((part) => part.text)
      .join('');
    if (joined) {
      return joined;
    }
  }

  throw new LlmError('Respons Anthropic tidak berisi teks', { provider: 'anthropic' });
}

function createLlmClient(config) {
  const provider = config.provider;
  const isMock = provider === 'mock';

  async function chat(prompt, history = []) {
    if (isMock) {
      return mockChat(prompt);
    }
    if (provider === 'openai') {
      return openAiChat(config, prompt, history);
    }
    if (provider === 'anthropic') {
      return anthropicChat(config, prompt, history);
    }
    throw new LlmError(`Provider tidak didukung: ${provider}`, { provider });
  }

  return Object.freeze({
    provider,
    model: config.model,
    isMock,
    chat,
  });
}

module.exports = {
  LlmError,
  createLlmClient,
  mockChat,
};

