'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const DATA_DIR = path.join(__dirname, '..', 'firmware-esp32s3', 'data');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.webp': 'image/webp',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
};

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function createMockServer(options = {}) {
  const opts = {
    host: '127.0.0.1',
    espToken: 'test-esp-token',
    bridgeToken: 'test-bridge-token',
    ...options,
  };

  const defaults = {
    voiceTranscript: 'buka laragon',
    voiceReply: '',
    hid: true,
    mode: 'STA',
    ip: '192.168.4.1',
    busyCount: 0,
    executeDelayMs: 0,
    executeError: '',
    executeFailAt: 0,
    chatReply: 'Mock bridge siap.',
    chatActions: [],
    chatDelayMs: 0,
    chatErrorStatus: 0,
    chatError: 'llm_error',
  };

  const state = { ...defaults };
  const requests = [];
  const metrics = { activeExecute: 0, maxActiveExecute: 0 };
  let executeCount = 0;

  function setCors(res) {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
    res.setHeader('Access-Control-Max-Age', '86400');
    res.setHeader('Cache-Control', 'no-store');
  }

  function sendJson(res, status, body) {
    const text = JSON.stringify(body);
    res.statusCode = status;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Length', Buffer.byteLength(text));
    res.end(text);
  }

  function readRaw(req, limit = 8192) {
    return new Promise((resolve, reject) => {
      const chunks = [];
      let size = 0;
      req.on('data', (chunk) => {
        size += chunk.length;
        if (size > limit) {
          reject(new Error('payload_too_large'));
          req.destroy();
          return;
        }
        chunks.push(chunk);
      });
      req.on('end', () => resolve(Buffer.concat(chunks)));
      req.on('error', reject);
    });
  }

  function readJson(req, limit = 8192) {
    return new Promise((resolve, reject) => {
      let raw = '';
      let size = 0;
      req.on('data', (chunk) => {
        size += chunk.length;
        if (size > limit) {
          reject(new Error('payload_too_large'));
          req.destroy();
          return;
        }
        raw += chunk.toString('utf8');
      });
      req.on('end', () => {
        if (!raw) {
          resolve({});
          return;
        }
        try {
          resolve(JSON.parse(raw));
        } catch {
          reject(new Error('invalid_json'));
        }
      });
      req.on('error', reject);
    });
  }

  function authorized(req, token) {
    return (req.headers.authorization || '') === `Bearer ${token}`;
  }

  function serveStatic(req, res, pathname) {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.statusCode = 405;
      res.end('Method not allowed');
      return;
    }
    if (pathname === '/favicon.ico') {
      res.statusCode = 204;
      res.end();
      return;
    }

    const rel = pathname.replace(/^\/+/, '') || 'index.html';
    if (rel.includes('..') || rel.includes('\\')) {
      res.statusCode = 403;
      res.end('Forbidden');
      return;
    }

    const file = path.resolve(DATA_DIR, rel);
    if (!file.startsWith(DATA_DIR + path.sep)) {
      res.statusCode = 403;
      res.end('Forbidden');
      return;
    }

    fs.readFile(file, (error, data) => {
      if (error) {
        res.statusCode = 404;
        res.setHeader('Content-Type', 'text/plain; charset=utf-8');
        res.end('Not found');
        return;
      }
      res.statusCode = 200;
      res.setHeader('Content-Type', MIME[path.extname(file).toLowerCase()] || 'application/octet-stream');
      res.setHeader('Content-Length', data.length);
      if (req.method === 'HEAD') res.end();
      else res.end(data);
    });
  }

  async function handleExecute(req, res) {
    if (!authorized(req, opts.espToken)) {
      requests.push({ route: 'execute', at: Date.now(), unauthorized: true });
      sendJson(res, 401, { ok: false, error: 'unauthorized' });
      return;
    }

    let body;
    try {
      body = await readJson(req, 2048);
    } catch (error) {
      sendJson(res, 400, { ok: false, error: error.message || 'invalid_json' });
      return;
    }
    if (!body || typeof body.cmd !== 'string' || !body.cmd) {
      sendJson(res, 400, { ok: false, error: 'invalid_cmd' });
      return;
    }

    requests.push({ route: 'execute', at: Date.now(), action: body });
    executeCount += 1;
    metrics.activeExecute += 1;
    metrics.maxActiveExecute = Math.max(metrics.maxActiveExecute, metrics.activeExecute);

    try {
      if (state.executeDelayMs > 0) await sleep(state.executeDelayMs);
      if (state.busyCount > 0) {
        state.busyCount -= 1;
        sendJson(res, 200, { ok: false, error: 'busy' });
        return;
      }
      if (state.executeFailAt > 0 && executeCount === state.executeFailAt) {
        sendJson(res, 200, { ok: false, error: state.executeError || 'unknown_cmd:FAIL' });
        return;
      }
      if (state.executeError) {
        sendJson(res, 200, { ok: false, error: state.executeError });
        return;
      }
      sendJson(res, 200, { ok: true, cmd: body.cmd });
    } finally {
      metrics.activeExecute -= 1;
    }
  }

  async function handleChat(req, res) {
    if (!authorized(req, opts.bridgeToken)) {
      sendJson(res, 401, { ok: false, error: 'unauthorized' });
      return;
    }

    let body;
    try {
      body = await readJson(req, 8192);
    } catch (error) {
      sendJson(res, 400, { ok: false, error: error.message || 'invalid_json' });
      return;
    }
    if (!body || typeof body.prompt !== 'string' || !body.prompt.trim()) {
      sendJson(res, 400, { ok: false, error: 'invalid_prompt' });
      return;
    }

    requests.push({
      route: 'chat',
      at: Date.now(),
      prompt: body.prompt,
      history: Array.isArray(body.history) ? body.history : [],
    });
    if (state.chatDelayMs > 0) await sleep(state.chatDelayMs);

    if (state.chatErrorStatus) {
      sendJson(res, state.chatErrorStatus, { ok: false, error: state.chatError });
      return;
    }

    sendJson(res, 200, {
      reply: state.chatReply,
      actions: Array.isArray(state.chatActions) ? state.chatActions : [],
    });
  }

  async function handleVoice(req, res) {
    if (!authorized(req, opts.bridgeToken)) {
      sendJson(res, 401, { ok: false, error: 'unauthorized' });
      return;
    }
    let body;
    try {
      body = await readRaw(req, 5000000);
    } catch (error) {
      const code = error && error.message === 'payload_too_large' ? 'payload_too_large' : 'invalid_audio';
      sendJson(res, code === 'payload_too_large' ? 413 : 400, { ok: false, error: code });
      return;
    }
    requests.push({ route: 'voice', at: Date.now(), size: body.length, contentType: req.headers['content-type'] || '' });
    if (state.chatDelayMs > 0) await sleep(state.chatDelayMs);
    if (state.chatErrorStatus) {
      sendJson(res, state.chatErrorStatus, { ok: false, error: state.chatError });
      return;
    }
    sendJson(res, 200, {
      transcript: state.voiceTranscript || 'perintah suara',
      reply: state.voiceReply || state.chatReply,
      actions: Array.isArray(state.chatActions) ? state.chatActions : [],
    });
  }

  const server = http.createServer(async (req, res) => {
    setCors(res);

    if (req.method === 'OPTIONS') {
      res.statusCode = 204;
      res.end();
      return;
    }

    let pathname;
    try {
      pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    } catch {
      sendJson(res, 400, { ok: false, error: 'bad_request' });
      return;
    }

    try {
      if (pathname === '/health' && req.method === 'GET') {
        sendJson(res, 200, { ok: true, provider: 'mock', mock: true });
        return;
      }

      if (pathname === '/api/status' && req.method === 'GET') {
        if (!authorized(req, opts.espToken)) {
          sendJson(res, 401, { ok: false, error: 'unauthorized' });
          return;
        }
        sendJson(res, 200, {
          ok: true,
          mode: state.mode,
          ip: state.ip,
          hid: Boolean(state.hid),
        });
        return;
      }

      if (pathname === '/api/execute' && req.method === 'POST') {
        await handleExecute(req, res);
        return;
      }

      if ((pathname === '/api/chat' || pathname === '/chat') && req.method === 'POST') {
        await handleChat(req, res);
        return;
      }

      if ((pathname === '/api/voice' || pathname === '/voice') && req.method === 'POST') {
        await handleVoice(req, res);
        return;
      }

      if (pathname === '/__mock/control' && req.method === 'POST') {
        let body;
        try {
          body = await readJson(req, 8192);
        } catch (error) {
          sendJson(res, 400, { ok: false, error: error.message || 'invalid_json' });
          return;
        }
        if (body.resetRequests) requests.length = 0;
        if (body.resetMetrics) {
          metrics.activeExecute = 0;
          metrics.maxActiveExecute = 0;
        }
        for (const [key, value] of Object.entries(body)) {
          if (key in state) state[key] = value;
        }
        sendJson(res, 200, { ok: true, state, requests: requests.length, metrics });
        return;
      }

      if (pathname === '/__mock/requests' && req.method === 'GET') {
        sendJson(res, 200, { ok: true, requests, metrics, state });
        return;
      }

      if (pathname.startsWith('/api/')) {
        sendJson(res, 404, { ok: false, error: 'not_found' });
        return;
      }

      serveStatic(req, res, pathname);
    } catch (error) {
      sendJson(res, 500, { ok: false, error: 'internal' });
    }
  });

  async function start(port = 0) {
    await new Promise((resolve, reject) => {
      const onError = (error) => {
        server.off('listening', onListening);
        reject(error);
      };
      const onListening = () => {
        server.off('error', onError);
        resolve();
      };
      server.once('error', onError);
      server.once('listening', onListening);
      server.listen(port, opts.host);
    });

    const address = server.address();
    const host = opts.host === '0.0.0.0' ? '127.0.0.1' : opts.host;
    return `http://${host}:${address.port}`;
  }

  function stop() {
    return new Promise((resolve) => {
      if (!server.listening) {
        resolve();
        return;
      }
      server.close(() => resolve());
    });
  }

  function reset(overrides = {}) {
    requests.length = 0;
    executeCount = 0;
    metrics.activeExecute = 0;
    metrics.maxActiveExecute = 0;
    Object.assign(state, defaults, overrides);
  }

  return {
    state,
    requests,
    metrics,
    start,
    stop,
    reset,
    server,
  };
}

if (require.main === module) {
  const mock = createMockServer();
  const port = Number.parseInt(process.env.MOCK_PORT || '4173', 10);
  mock.start(port).then((baseUrl) => {
    console.log(`Mock server: ${baseUrl}`);
    console.log(`ESP token: ${mock.state ? 'test-esp-token' : ''}`);
    console.log('Bridge token: test-bridge-token');
  });
}

module.exports = { createMockServer, DATA_DIR };
