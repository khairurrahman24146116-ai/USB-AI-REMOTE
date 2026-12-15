// api/voice.js - entry point serverless untuk voice note (STT -> LLM).
// BELUM DIUJI DEPLOY.
'use strict';

const { loadConfig } = require('../src/config');
const { createApp } = require('../src/app');

const app = createApp({ config: loadConfig(process.env) });

module.exports = app;
