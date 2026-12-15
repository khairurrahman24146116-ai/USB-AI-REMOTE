// app.js - Express app factory. Dibuat tanpa listen agar bisa dipakai
// lokal (server.js) maupun sebagai fungsi serverless (api/chat.js).
'use strict';

const express = require('express');
const { loadConfig } = require('./config');
const { createLlmClient } = require('./llm_client');
const { parseLlmResponse } = require('./command_parser');
const { isAuthorized } = require('./security');

function createApp(options = {}) {
  const config = options.config || loadConfig(options.env || process.env);
  const llm = options.llm || createLlmClient(config.llm);
  const app = express();

  app.disable('x-powered-by');

  app.use((req, res, next) => {
    res.setHeader('Access-Control-Allow-Origin', config.corsOrigin);
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
    res.setHeader('Access-Control-Max-Age', '86400');
    res.setHeader('Cache-Control', 'no-store');
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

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

    let llmText;
    try {
      llmText = await llm.chat(cleanPrompt);
    } catch (error) {
      const status = error && error.status ? error.status : 'n/a';
      const detail = error && typeof error.providerMessage === 'string' && error.providerMessage
        ? error.providerMessage.replace(/\s+/g, ' ')
        : 'n/a';
      console.error(`[bridge] LLM error provider=${llm.provider} status=${status} message=${detail}`);
      res.status(502).json({ error: 'llm_error' });
      return;
    }

    const parsed = parseLlmResponse(llmText, {
      maxActions: config.maxActions,
      maxReplyChars: config.maxReplyChars,
    });

    if (!parsed.ok) {
      console.error('[bridge] respons LLM tidak valid');
      res.status(502).json({ error: 'invalid_llm_response' });
      return;
    }

    if (parsed.dropped > 0) {
      console.warn(`[bridge] ${parsed.dropped} aksi dibuang`);
    }

    res.json({
      reply: parsed.reply,
      actions: parsed.actions,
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
  return app;
}

module.exports = { createApp };
