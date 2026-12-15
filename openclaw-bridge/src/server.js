// server.js - entry point lokal (npm start).
'use strict';

require('dotenv').config({ quiet: true });

const { loadConfig } = require('./config');
const { createApp } = require('./app');

function main() {
  let config;
  try {
    config = loadConfig(process.env);
  } catch (error) {
    console.error(`[bridge] konfigurasi tidak valid: ${error.message}`);
    process.exitCode = 1;
    return;
  }

  const app = createApp({ config });
  const server = app.listen(config.port, () => {
    const mode = config.llm.provider === 'mock' ? ' (MOCK)' : '';
    console.log(`[bridge] listening on :${config.port} provider=${config.llm.provider}${mode}`);
    if (!config.bridgeToken) {
      console.warn('[bridge] BRIDGE_TOKEN kosong: semua request /api/chat akan 401');
    }
  });

  server.on('error', (error) => {
    console.error(`[bridge] gagal listen: ${error.code || error.name}`);
    process.exitCode = 1;
  });

  let closing = false;
  const shutdown = () => {
    if (closing) {
      return;
    }
    closing = true;
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(1), 5000).unref();
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

if (require.main === module) {
  main();
}

module.exports = { main };
