// api/chat.js - entry point serverless (contoh Vercel).
// BELUM DIUJI DEPLOY. Aplikasi yang sama juga berjalan lokal lewat src/server.js.
'use strict';

const { loadConfig } = require('../src/config');
const { createApp } = require('../src/app');

const app = createApp({ config: loadConfig(process.env) });

module.exports = app;
