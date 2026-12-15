// app.js - Express app factory. Dibuat tanpa listen agar bisa dipakai
// lokal (server.js) maupun sebagai fungsi serverless (api/chat.js).
'use strict';

const express = require('express');
const { loadConfig } = require('./config');
const { createLlmClient } = require('./llm_client');
const { createSttClient } = require('./stt_client');
const { parseLlmResponse } = require('./command_parser');
const { isAuthorized } = require('./security');

const DEFAULT_MAX_HISTORY_MESSAGES = 6;
const DEFAULT_MAX_HISTORY_CHARS = 2000;

function normalizeHistory(raw, config) {
  if (raw === undefined || raw === null) {
    return { ok: true, history: [] };
  }
  if (!Array.isArray(raw)) {
    return { ok: false };
  }

  const maxMessages = Number.isInteger(config.maxHistoryMessages)
    ? config.maxHistoryMessages
    : DEFAULT_MAX_HISTORY_MESSAGES;
  const maxChars = Number.isInteger(config.maxHistoryChars)
    ? config.maxHistoryChars
    : DEFAULT_MAX_HISTORY_CHARS;

  if (maxMessages === 0 || maxChars === 0) {
    return { ok: true, history: [] };
  }

  const history = [];
  let totalChars = 0;
  for (const item of raw.slice(-maxMessages)) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      return { ok: false };
    }
    if (item.role !== 'user' && item.role !== 'assistant') {
      return { ok: false };
    }
    if (typeof item.content !== 'string') {
      return { ok: false };
    }
    const content = item.content.trim();
    if (!content) {
      continue;
    }
    totalChars += content.length;
    if (content.length > maxChars || totalChars > maxChars) {
      return { ok: false };
    }
    history.push({ role: item.role, content });
  }

  return { ok: true, history };
}

async function runChat(llm, config, prompt, history) {
  let llmText;
  try {
    llmText = await llm.chat(prompt, history);
  } catch (error) {
    const status = error && error.status ? error.status : 'n/a';
    const detail = error && typeof error.providerMessage === 'string' && error.providerMessage
      ? error.providerMessage.replace(/\s+/g, ' ')
      : 'n/a';
    console.error(`[bridge] LLM error provider=${llm.provider} status=${status} message=${detail}`);
    return { status: 502, body: { error: 'llm_error' } };
  }

  const parsed = parseLlmResponse(llmText, {
    maxActions: config.maxActions,
    maxReplyChars: config.maxReplyChars,
  });

  if (!parsed.ok) {
    console.error('[bridge] respons LLM tidak valid');
    return { status: 502, body: { error: 'invalid_llm_response' } };
  }

  if (parsed.dropped > 0) {
    console.warn(`[bridge] ${parsed.dropped} aksi dibuang`);
  }

  return { status: 200, body: { reply: parsed.reply, actions: parsed.actions } };
}

function audioContentType(req) {
  const raw = String(req.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
  return raw;
}

function isSupportedAudio(contentType) {
  return contentType.startsWith('audio/') || contentType === 'application/octet-stream' || contentType === 'video/webm' || contentType === 'video/mp4';
}

function createApp(options = {}) {
  const config = options.config || loadConfig(options.env || process.env);
  const llm = options.llm || createLlmClient(config.llm);
  const stt = options.stt || createSttClient(config.stt || {});
  const app = express();

  app.disable('x-powered-by');

  app.use((req, res, next) => {
    res.setHeader('Access-Control-Allow-Origin', config.corsOrigin);
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type, X-Voice-Language');
    res.setHeader('Access-Control-Max-Age', '86400');
    res.setHeader('Cache-Control', 'no-store');
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  // Audio mentah untuk endpoint VN. Body berupa Buffer.
  app.use('/api/voice', express.raw({
    limit: config.audioLimitBytes || 4000000,
    type: (req) => {
      const contentType = audioContentType(req);
      return contentType.startsWith('audio/') || contentType === 'application/octet-stream' || contentType === 'video/webm' || contentType === 'video/mp4';
    },
  }));

  // UI boleh mengirim JSON dengan Content-Type application/json atau text/plain.
  app.use(express.json({
    limit: config.bodyLimitBytes,
    type: (req) => {
      const contentType = req.headers['content-type'] || '';
      return contentType.includes('application/json') || contentType.includes('text/plain');
    },
  }));

  app.get('/health', (req, res) => {
    res.json({
      ok: true,
      provider: llm.provider,
      mock: llm.isMock,
    });
  });

  app.post('/api/chat', async (req, res) => {
    if (!isAuthorized(req, config.bridgeToken)) {
      res.status(401).json({ error: 'unauthorized' });
      return;
    }

    const prompt = req.body ? req.body.prompt : null;
    if (typeof prompt !== 'string' || prompt.trim().length === 0) {
      res.status(400).json({ error: 'invalid_prompt' });
      return;
    }

    const cleanPrompt = prompt.trim();
    if (cleanPrompt.length > config.maxPromptChars) {
      res.status(413).json({ error: 'prompt_too_large' });
      return;
    }

    const historyResult = normalizeHistory(req.body ? req.body.history : undefined, config);
    if (!historyResult.ok) {
      res.status(400).json({ error: 'invalid_history' });
      return;
    }

    const result = await runChat(llm, config, cleanPrompt, historyResult.history);
    res.status(result.status).json(result.body);
  });

  app.post('/api/voice', async (req, res) => {
    if (!isAuthorized(req, config.bridgeToken)) {
      res.status(401).json({ error: 'unauthorized' });
      return;
    }

    if (!stt.enabled) {
      res.status(503).json({ error: 'stt_not_configured' });
      return;
    }

    const contentType = audioContentType(req);
    if (!isSupportedAudio(contentType)) {
      res.status(400).json({ error: 'invalid_audio' });
      return;
    }

    const audio = Buffer.isBuffer(req.body) ? req.body : null;
    if (!audio || audio.length === 0) {
      res.status(400).json({ error: 'invalid_audio' });
      return;
    }

    let transcript;
    try {
      transcript = await stt.transcribe(audio, contentType);
    } catch (error) {
      const status = error && error.status ? error.status : 'n/a';
      const detail = error && typeof error.providerMessage === 'string' && error.providerMessage
        ? error.providerMessage.replace(/\s+/g, ' ')
        : 'n/a';
      console.error(`[bridge] STT error provider=${stt.provider} status=${status} message=${detail}`);
      if (error && error.name === 'SttError' && error.message === 'Tipe audio tidak didukung') {
        res.status(400).json({ error: 'unsupported_audio' });
        return;
      }
      res.status(502).json({ error: 'stt_error' });
      return;
    }

    if (!transcript || transcript.length === 0) {
      res.status(502).json({ error: 'transcript_empty' });
      return;
    }
    if (transcript.length > config.maxPromptChars) {
      res.status(413).json({ error: 'transcript_too_large' });
      return;
    }

    const result = await runChat(llm, config, transcript, []);
    if (result.status !== 200) {
      res.status(result.status).json(result.body);
      return;
    }

    res.status(200).json({
      transcript,
      reply: result.body.reply,
      actions: result.body.actions,
    });
  });

  app.use((req, res) => {
    res.status(404).json({ error: 'not_found' });
  });

  // Jangan pernah log body/header: bisa berisi token atau prompt pengguna.
  app.use((error, req, res, next) => {
    if (error && error.type === 'entity.too.large') {
      res.status(413).json({ error: 'payload_too_large' });
      return;
    }
    if (error instanceof SyntaxError) {
      res.status(400).json({ error: 'invalid_json' });
      return;
    }
    if (error && error.status === 400) {
      res.status(400).json({ error: 'bad_request' });
      return;
    }
    console.error('[bridge] internal error');
    res.status(500).json({ error: 'internal' });
  });

  app.locals.config = config;
  app.locals.llm = llm;
  app.locals.stt = stt;
  return app;
}

module.exports = { createApp };
