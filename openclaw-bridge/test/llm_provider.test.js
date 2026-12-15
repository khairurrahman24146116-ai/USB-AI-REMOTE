'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { createLlmClient } = require('../src/llm_client');
const { loadConfig } = require('../src/config');

function stubFetch(payload, status = 200) {
  const originalFetch = global.fetch;
  let captured = null;

  global.fetch = async (url, init) => {
    captured = { url, init };
    return new Response(JSON.stringify(payload), {
      status,
      headers: { 'content-type': 'application/json' },
    });
  };

  return {
    captured: () => captured,
    restore: () => {
      global.fetch = originalFetch;
    },
  };
}

test('openai memakai endpoint, header, dan body yang benar', async () => {
  const stub = stubFetch({
    choices: [{ message: { content: '{"reply":"ok","actions":[]}' } }],
  });

  try {
    const client = createLlmClient({
      provider: 'openai',
      apiKey: 'secret-openai',
      model: 'gpt-test',
      baseUrl: 'https://example.test/v1',
      timeoutMs: 1000,
    });
    const text = await client.chat('halo');
    assert.equal(text, '{"reply":"ok","actions":[]}');

    const request = stub.captured();
    assert.equal(request.url, 'https://example.test/v1/chat/completions');
    assert.equal(request.init.method, 'POST');
    assert.equal(request.init.headers.authorization, 'Bearer secret-openai');
    assert.ok(request.init.signal);

    const body = JSON.parse(request.init.body);
    assert.equal(body.model, 'gpt-test');
    assert.equal(body.messages[0].role, 'system');
    assert.match(body.messages[0].content, /Hanya gunakan "cmd"/);
    assert.deepEqual(body.messages[1], { role: 'user', content: 'halo' });
  } finally {
    stub.restore();
  }
});

test('openai menyertakan history sebelum pesan terakhir', async () => {
  const stub = stubFetch({
    choices: [{ message: { content: '{"reply":"ok","actions":[]}' } }],
  });

  try {
    const client = createLlmClient({
      provider: 'openai',
      apiKey: 'secret-openai',
      model: 'gpt-test',
      baseUrl: 'https://example.test/v1',
      timeoutMs: 1000,
    });
    await client.chat('Kenapa?', [
      { role: 'user', content: 'Bisa baca komputer ku?' },
      { role: 'assistant', content: 'Tidak bisa.' },
    ]);

    const body = JSON.parse(stub.captured().init.body);
    assert.deepEqual(body.messages, [
      { role: 'system', content: body.messages[0].content },
      { role: 'user', content: 'Bisa baca komputer ku?' },
      { role: 'assistant', content: 'Tidak bisa.' },
      { role: 'user', content: 'Kenapa?' },
    ]);
    assert.match(body.messages[0].content, /Riwayat percakapan/);
  } finally {
    stub.restore();
  }
});

test('anthropic memakai endpoint, header, dan body yang benar', async () => {
  const stub = stubFetch({
    content: [{ type: 'text', text: '{"reply":"ok","actions":[]}' }],
  });

  try {
    const client = createLlmClient({
      provider: 'anthropic',
      apiKey: 'secret-anthropic',
      model: 'claude-test',
      baseUrl: 'https://example.test/v1',
      timeoutMs: 1000,
    });
    const text = await client.chat('halo');
    assert.equal(text, '{"reply":"ok","actions":[]}');

    const request = stub.captured();
    assert.equal(request.url, 'https://example.test/v1/messages');
    assert.equal(request.init.headers['x-api-key'], 'secret-anthropic');
    assert.equal(request.init.headers['anthropic-version'], '2023-06-01');

    const body = JSON.parse(request.init.body);
    assert.equal(body.model, 'claude-test');
    assert.match(body.system, /Hanya gunakan "cmd"/);
    assert.deepEqual(body.messages, [{ role: 'user', content: 'halo' }]);
  } finally {
    stub.restore();
  }
});

test('error provider tidak membocorkan API key', async () => {
  const stub = stubFetch({ error: { message: 'unauthorized' } }, 401);

  try {
    const client = createLlmClient({
      provider: 'openai',
      apiKey: 'secret-openai',
      model: 'gpt-test',
      baseUrl: 'https://example.test/v1',
      timeoutMs: 1000,
    });

    await assert.rejects(client.chat('halo'), (error) => {
      assert.equal(error.name, 'LlmError');
      assert.equal(error.status, 401);
      assert.ok(!error.message.includes('secret-openai'));
      return true;
    });
  } finally {
    stub.restore();
  }
});

test('openai menormalkan trailing slash base URL', async () => {
  const stub = stubFetch({
    choices: [{ message: { content: '{"reply":"ok","actions":[]}' } }],
  });

  try {
    const client = createLlmClient({
      provider: 'openai',
      apiKey: 'secret-openai',
      model: 'gpt-test',
      baseUrl: 'https://example.test/v1///',
      timeoutMs: 1000,
    });
    await client.chat('halo');
    assert.equal(stub.captured().url, 'https://example.test/v1/chat/completions');
  } finally {
    stub.restore();
  }
});

test('anthropic menormalkan trailing slash base URL', async () => {
  const stub = stubFetch({
    content: [{ type: 'text', text: '{"reply":"ok","actions":[]}' }],
  });

  try {
    const client = createLlmClient({
      provider: 'anthropic',
      apiKey: 'secret-anthropic',
      model: 'claude-test',
      baseUrl: 'https://example.test/v1/',
      timeoutMs: 1000,
    });
    await client.chat('halo');
    assert.equal(stub.captured().url, 'https://example.test/v1/messages');
  } finally {
    stub.restore();
  }
});

test('LLM_BASE_URL kustom dipakai untuk openai tanpa double slash', async () => {
  const config = loadConfig({
    LLM_PROVIDER: 'openai',
    LLM_API_KEY: 'secret-openai',
    LLM_MODEL: 'gpt-test',
    LLM_BASE_URL: 'https://example.test/v1/',
  });
  const stub = stubFetch({
    choices: [{ message: { content: '{"reply":"ok","actions":[]}' } }],
  });

  try {
    const client = createLlmClient(config.llm);
    await client.chat('halo');
    assert.equal(stub.captured().url, 'https://example.test/v1/chat/completions');
    assert.equal(stub.captured().init.headers.authorization, 'Bearer secret-openai');
  } finally {
    stub.restore();
  }
});

function captureConsole(method) {
  const original = console[method];
  const lines = [];
  console[method] = (...args) => {
    lines.push(args.join(' '));
  };
  return {
    lines,
    restore: () => {
      console[method] = original;
    },
  };
}

test('provider error menyimpan status dan pesan tanpa API key', async () => {
  const stub = stubFetch({ error: { message: 'invalid key secret-openai' } }, 401);

  try {
    const client = createLlmClient({
      provider: 'openai',
      apiKey: 'secret-openai',
      model: 'gpt-test',
      baseUrl: 'https://example.test/v1',
      timeoutMs: 1000,
    });

    await assert.rejects(client.chat('halo'), (error) => {
      assert.equal(error.name, 'LlmError');
      assert.equal(error.status, 401);
      assert.match(error.providerMessage, /invalid key/);
      assert.ok(!error.providerMessage.includes('secret-openai'));
      return true;
    });
  } finally {
    stub.restore();
  }
});

test('log request hanya memuat model dan nama parameter', async () => {
  const stub = stubFetch({
    choices: [{ message: { content: '{"reply":"ok","actions":[]}' } }],
  });
  const logs = captureConsole('log');

  try {
    const client = createLlmClient({
      provider: 'openai',
      apiKey: 'secret-openai',
      model: 'gpt-test',
      baseUrl: 'https://example.test/v1',
      timeoutMs: 1000,
    });
    await client.chat('prompt-rahasia-panjang');

    const text = logs.lines.join('\n');
    assert.match(text, /provider=openai/);
    assert.match(text, /model=gpt-test/);
    assert.match(text, /params=.*messages/);
    assert.ok(!text.includes('prompt-rahasia-panjang'));
    assert.ok(!text.includes('secret-openai'));
  } finally {
    logs.restore();
    stub.restore();
  }
});
