'use strict';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const { chromium } = require('playwright');
const { createMockServer } = require('./mock-server');

const SHOTS = path.join(__dirname, 'screenshots');

let mock;
let browser;
let baseUrl;

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function openPage(stateOverrides = {}, settingsOverrides = {}, extraInit = null) {
  mock.reset(stateOverrides);
  const settings = {
    espIp: '',
    aiEndpoint: `${baseUrl}/api/chat`,
    espToken: 'test-esp-token',
    bridgeToken: 'test-bridge-token',
    sensitivity: 2,
    ...settingsOverrides,
  };

  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
  });
  await context.addInitScript((value) => {
    try {
      localStorage.setItem('usbAiRemote.v2', JSON.stringify(value));
    } catch {
      // localStorage bisa diblokir; halaman tetap harus memakai default.
    }
  }, settings);
  if (extraInit) {
    await context.addInitScript(extraInit);
  }

  const page = await context.newPage();
  const external = [];
  const errors = [];
  page.on('request', (request) => {
    try {
      const url = new URL(request.url());
      if ((url.protocol === 'http:' || url.protocol === 'https:') && url.origin !== baseUrl) {
        external.push(request.url());
      }
    } catch {
      // Abaikan URL non-HTTP.
    }
  });
  page.on('pageerror', (error) => errors.push(error.message));

  await page.goto(`${baseUrl}/`, { waitUntil: 'load' });
  return {
    page,
    context,
    external,
    errors,
    async close() {
      await context.close();
    },
  };
}

async function waitConnected(page) {
  await page.waitForFunction(
    () => document.getElementById('txtEsp')?.textContent.includes('Connected'),
    null,
    { timeout: 8000 },
  );
}

async function sendPrompt(page, text) {
  await page.locator('#chatInput').fill(text);
  await page.locator('#chatForm button[type="submit"]').click();
}

function executeActions() {
  return mock.requests
    .filter((item) => item.route === 'execute')
    .map((item) => item.action);
}

before(async () => {
  fs.mkdirSync(SHOTS, { recursive: true });
  mock = createMockServer();
  baseUrl = await mock.start(0);
  browser = await chromium.launch({ headless: true });
});

after(async () => {
  if (browser) await browser.close();
  if (mock) await mock.stop();
});

test('UI lokal: status, tab, pengaturan, tanpa request eksternal', async () => {
  const ctx = await openPage({}, {});
  try {
    const { page, external, errors } = ctx;
    await waitConnected(page);

    const aiText = await page.locator('#txtAi').textContent();
    const meta = await page.locator('#espMeta').textContent();
    assert.match(aiText, /Online/);
    assert.match(meta, /Mode STA/);
    assert.match(meta, /192\.168\.4\.1/);
    assert.equal(await page.locator('#hidWarn').evaluate((el) => el.classList.contains('hidden')), true);
    assert.equal(await page.locator('#tab-chat').evaluate((el) => el.classList.contains('active')), true);

    await page.locator('[data-tab="macros"]').click();
    await page.waitForFunction(() => document.querySelectorAll('#macroGrid button').length >= 18);
    assert.equal(await page.locator('#tab-macros').evaluate((el) => el.classList.contains('active')), true);
    await wait(350);
    await page.screenshot({ path: path.join(SHOTS, 'ui-macros.png'), fullPage: true });

    await page.locator('[data-tab="pad"]').click();
    await wait(350);
    await page.screenshot({ path: path.join(SHOTS, 'ui-touchpad.png'), fullPage: true });

    await page.locator('#openSettings').click();
    assert.equal(await page.locator('#modal').evaluate((el) => el.classList.contains('hidden')), false);
    assert.equal(await page.locator('#setEspToken').getAttribute('type'), 'password');
    assert.equal(await page.locator('#setBridgeToken').getAttribute('type'), 'password');
    await wait(400);
    await page.screenshot({ path: path.join(SHOTS, 'ui-settings.png'), fullPage: true });

    assert.deepEqual(external, [], `request eksternal tidak boleh ada: ${external.join(', ')}`);
    assert.deepEqual(errors, [], `pageerror: ${errors.join(' | ')}`);
  } finally {
    await ctx.close();
  }
});

test('status HID false menampilkan peringatan', async () => {
  const ctx = await openPage({ hid: false }, {});
  try {
    const { page } = ctx;
    await page.waitForFunction(
      () => document.getElementById('txtEsp')?.textContent.includes('HID off'),
      null,
      { timeout: 8000 },
    );
    const hidden = await page.locator('#hidWarn').evaluate((el) => el.classList.contains('hidden'));
    assert.equal(hidden, false);
    const dot = await page.locator('#dotEsp').getAttribute('class');
    assert.match(dot, /wait/);
    await page.screenshot({ path: path.join(SHOTS, 'ui-hid-off.png'), fullPage: true });
  } finally {
    await ctx.close();
  }
});

test('macro retry sekali saat busy', async () => {
  const ctx = await openPage({ busyCount: 1 }, {});
  try {
    const { page } = ctx;
    await waitConnected(page);
    await page.locator('[data-tab="macros"]').click();
    await page.locator('[data-macro-id="copy"]').click();

    await page.waitForFunction(
      () => document.getElementById('toast')?.textContent.includes('Copy: selesai'),
      null,
      { timeout: 8000 },
    );

    const executes = mock.requests.filter((item) => item.route === 'execute');
    assert.equal(executes.length, 2);
    assert.deepEqual(executes[0].action, { cmd: 'combo', keys: ['CTRL', 'C'] });
    assert.deepEqual(executes[1].action, { cmd: 'combo', keys: ['CTRL', 'C'] });
  } finally {
    await ctx.close();
  }
});

test('token ESP32 salah memunculkan error 401', async () => {
  const ctx = await openPage({}, { espToken: 'token-salah' });
  try {
    const { page } = ctx;
    await page.locator('[data-tab="macros"]').click();
    await page.locator('[data-macro-id="copy"]').click();

    await page.waitForFunction(
      () => document.getElementById('toast')?.textContent.includes('Token salah'),
      null,
      { timeout: 8000 },
    );
    const executes = mock.requests.filter((item) => item.route === 'execute');
    assert.equal(executes.length, 1);
    await page.waitForFunction(
      () => document.getElementById('txtEsp')?.textContent.includes('Disconnected'),
      null,
      { timeout: 8000 },
    );
  } finally {
    await ctx.close();
  }
});

test('touchpad: maksimal satu request dan tap menjadi klik kiri', async () => {
  const ctx = await openPage({ executeDelayMs: 120 }, {});
  try {
    const { page } = ctx;
    await waitConnected(page);
    await page.locator('[data-tab="pad"]').click();
    const box = await page.locator('#pad').boundingBox();
    assert.ok(box);

    const startX = box.x + box.width / 2;
    const startY = box.y + box.height / 2;
    await page.mouse.move(startX, startY);
    await page.mouse.down();
    await page.mouse.move(startX + 80, startY + 40, { steps: 24 });
    await page.mouse.up();
    await wait(1200);

    const moves = mock.requests.filter((item) => item.route === 'execute' && item.action.cmd === 'mouse_move');
    assert.ok(moves.length >= 1);
    assert.ok(mock.metrics.maxActiveExecute <= 1);
    const totalDx = moves.reduce((sum, item) => sum + item.action.dx, 0);
    const totalDy = moves.reduce((sum, item) => sum + item.action.dy, 0);
    assert.ok(totalDx > 0);
    assert.ok(totalDy > 0);
    assert.equal(
      mock.requests.filter((item) => item.route === 'execute' && item.action.cmd === 'mouse_click').length,
      0,
    );

    await page.mouse.click(startX, startY);
    await wait(700);
    const clicks = mock.requests.filter((item) => item.route === 'execute' && item.action.cmd === 'mouse_click');
    assert.equal(clicks.length, 1);
    assert.equal(clicks[0].action.button, 'left');
  } finally {
    await ctx.close();
  }
});

test('chat bridge menjalankan aksi ke ESP32', async () => {
  const ctx = await openPage({
    chatReply: 'Volume dinaikkan.',
    chatActions: [{ cmd: 'media', key: 'VOL_UP' }],
  }, {});
  try {
    const { page } = ctx;
    await waitConnected(page);
    await page.locator('#chatInput').fill('Naikkan volume');
    await page.locator('#chatForm button[type="submit"]').click();

    await page.waitForFunction(
      () => document.getElementById('chatLog')?.textContent.includes('Volume dinaikkan.'),
      null,
      { timeout: 8000 },
    );
    await page.waitForFunction(
      () => document.getElementById('chatLog')?.textContent.includes('media VOL_UP - OK'),
      null,
      { timeout: 8000 },
    );

    const chats = mock.requests.filter((item) => item.route === 'chat');
    const executes = mock.requests.filter((item) => item.route === 'execute');
    assert.equal(chats.length, 1);
    assert.equal(chats[0].prompt, 'Naikkan volume');
    assert.deepEqual(executes[0].action, { cmd: 'media', key: 'VOL_UP' });
    await wait(500);
    await page.screenshot({ path: path.join(SHOTS, 'ui-chat.png'), fullPage: true });
  } finally {
    await ctx.close();
  }
});

test('chat mengirim riwayat percakapan untuk follow-up', async () => {
  const ctx = await openPage({ chatReply: 'Jawaban.', chatActions: [] }, {});
  try {
    const { page } = ctx;
    await waitConnected(page);
    await sendPrompt(page, 'Bisa baca komputer ku?');
    await page.waitForFunction(
      () => document.getElementById('chatLog')?.textContent.includes('Jawaban.'),
      null,
      { timeout: 8000 },
    );
    await page.waitForFunction(
      () => !document.querySelector('#chatForm button[type="submit"]')?.disabled,
      null,
      { timeout: 8000 },
    );

    await sendPrompt(page, 'Kenapa?');
    for (let i = 0; i < 50; i += 1) {
      if (mock.requests.filter((item) => item.route === 'chat').length >= 2) break;
      await wait(100);
    }

    const chats = mock.requests.filter((item) => item.route === 'chat');
    assert.equal(chats.length, 2);
    assert.deepEqual(chats[0].history, []);
    assert.deepEqual(chats[1].history, [
      { role: 'user', content: 'Bisa baca komputer ku?' },
      { role: 'assistant', content: 'Jawaban.' },
    ]);
  } finally {
    await ctx.close();
  }
});

test('mode lokal tanpa endpoint AI: kunci layar dikirim ke ESP32', async () => {
  const ctx = await openPage({}, { aiEndpoint: '' });
  try {
    const { page } = ctx;
    await waitConnected(page);
    await sendPrompt(page, 'Kunci layar laptop');

    await page.waitForFunction(
      () => document.getElementById('chatLog')?.textContent.includes('Mode lokal (tanpa AI)'),
      null,
      { timeout: 8000 },
    );
    await page.waitForFunction(
      () => document.getElementById('chatLog')?.textContent.includes('combo GUI+L - OK'),
      null,
      { timeout: 8000 },
    );

    assert.equal(mock.requests.filter((item) => item.route === 'chat').length, 0);
    assert.deepEqual(executeActions()[0], { cmd: 'combo', keys: ['GUI', 'L'] });
    assert.equal(await page.locator('#txtAi').textContent(), 'AI Bridge: mode lokal');
    assert.equal(await page.locator('#chatLog .text-red-200').count(), 0);
    await page.screenshot({ path: path.join(SHOTS, 'ui-local-mode.png'), fullPage: true });
  } finally {
    await ctx.close();
  }
});

test('bridge mati: fallback ke mode lokal dan memberi tahu', async () => {
  const ctx = await openPage({}, { aiEndpoint: 'http://127.0.0.1:59999/api/chat' });
  try {
    const { page } = ctx;
    await sendPrompt(page, 'Naikkan volume');

    await page.waitForFunction(
      () => document.getElementById('chatLog')?.textContent.includes('Beralih ke mode lokal tanpa AI'),
      null,
      { timeout: 10000 },
    );
    await page.waitForFunction(
      () => document.getElementById('chatLog')?.textContent.includes('media VOL_UP - OK'),
      null,
      { timeout: 8000 },
    );

    const log = await page.locator('#chatLog').textContent();
    assert.match(log, /Bridge tidak tersedia/);
    assert.match(log, /Mode lokal \(tanpa AI\)/);
    assert.equal(mock.requests.filter((item) => item.route === 'chat').length, 0);
    assert.deepEqual(executeActions()[0], { cmd: 'media', key: 'VOL_UP' });
  } finally {
    await ctx.close();
  }
});

test('mode lokal: kalimat tidak dikenal menampilkan contoh, bukan error', async () => {
  const ctx = await openPage({}, { aiEndpoint: '' });
  try {
    const { page } = ctx;
    await waitConnected(page);
    await sendPrompt(page, 'halo apa kabar');

    await page.waitForFunction(
      () => document.getElementById('chatLog')?.textContent.includes('Contoh perintah yang didukung'),
      null,
      { timeout: 8000 },
    );

    const log = await page.locator('#chatLog').textContent();
    assert.match(log, /Mode lokal \(tanpa AI\)/);
    assert.match(log, /Buka Notepad dan tulis halo dunia/);
    assert.equal(executeActions().length, 0);
    assert.equal(await page.locator('#chatLog .text-red-200').count(), 0);
  } finally {
    await ctx.close();
  }
});

test('demo lokal: buka Notepad dan tulis teks', async () => {
  const ctx = await openPage({}, { aiEndpoint: '' });
  try {
    const { page } = ctx;
    await waitConnected(page);
    await sendPrompt(page, 'Buka Notepad dan tulis Halo Dunia');

    await page.waitForFunction(
      () => document.getElementById('chatLog')?.textContent.includes('type "Halo Dunia" - OK'),
      null,
      { timeout: 10000 },
    );

    assert.deepEqual(executeActions(), [
      { cmd: 'combo', keys: ['GUI', 'R'] },
      { cmd: 'type', text: 'notepad' },
      { cmd: 'key', key: 'ENTER' },
      { cmd: 'type', text: 'Halo Dunia' },
    ]);
    assert.equal(
      mock.requests.some((item) => item.action && item.action.cmd === 'delay'),
      false,
    );
  } finally {
    await ctx.close();
  }
});

test('demo lokal: buka browser dan cari kata', async () => {
  const ctx = await openPage({}, { aiEndpoint: '' });
  try {
    const { page } = ctx;
    await waitConnected(page);
    await sendPrompt(page, 'Buka browser dan cari berita hari ini');

    await page.waitForFunction(
      () => document.getElementById('chatLog')?.textContent.includes('type "berita hari ini" - OK'),
      null,
      { timeout: 10000 },
    );

    assert.deepEqual(executeActions(), [
      { cmd: 'combo', keys: ['GUI', 'R'] },
      { cmd: 'type', text: 'msedge' },
      { cmd: 'key', key: 'ENTER' },
      { cmd: 'combo', keys: ['CTRL', 'L'] },
      { cmd: 'type', text: 'berita hari ini' },
      { cmd: 'key', key: 'ENTER' },
    ]);
  } finally {
    await ctx.close();
  }
});

test('error bridge ditampilkan tanpa mengirim aksi', async () => {
  const ctx = await openPage({ chatErrorStatus: 502, chatError: 'llm_error' }, {});
  try {
    const { page } = ctx;
    await page.locator('#chatInput').fill('Tes error');
    await page.locator('#chatForm button[type="submit"]').click();

    await page.waitForFunction(
      () => document.getElementById('chatLog')?.textContent.includes('Bridge gagal menghubungi LLM'),
      null,
      { timeout: 8000 },
    );
    assert.equal(mock.requests.filter((item) => item.route === 'execute').length, 0);
  } finally {
    await ctx.close();
  }
});

test('prompt terlalu panjang (413) dipetakan ke pesan UI', async () => {
  const ctx = await openPage({ chatErrorStatus: 413, chatError: 'prompt_too_large' }, {});
  try {
    const { page } = ctx;
    await page.locator('#chatInput').fill('Prompt panjang');
    await page.locator('#chatForm button[type="submit"]').click();
    await page.waitForFunction(
      () => document.getElementById('chatLog')?.textContent.includes('Prompt terlalu panjang'),
      null,
      { timeout: 8000 },
    );
    assert.equal(mock.requests.filter((item) => item.route === 'execute').length, 0);
  } finally {
    await ctx.close();
  }
});

test('unknown_cmd dari firmware dipetakan ke pesan UI', async () => {
  const ctx = await openPage({ executeError: 'unknown_cmd:FOO' }, {});
  try {
    const { page } = ctx;
    await waitConnected(page);
    await page.locator('[data-tab="macros"]').click();
    await page.locator('[data-macro-id="copy"]').click();
    await page.waitForFunction(
      () => document.getElementById('toast')?.textContent.includes('Perintah tidak dikenal'),
      null,
      { timeout: 8000 },
    );
    assert.equal(mock.requests.filter((item) => item.route === 'execute').length, 1);
  } finally {
    await ctx.close();
  }
});

test('timeout request execute dipetakan ke pesan UI', async () => {
  const ctx = await openPage({ executeDelayMs: 250 }, {});
  try {
    const { page } = ctx;
    await waitConnected(page);
    const message = await page.evaluate(async () => {
      const api = await import(new URL('assets/js/api.js', location.href).href);
      const settings = JSON.parse(localStorage.getItem('usbAiRemote.v2'));
      try {
        await api.executeAction(settings, { cmd: 'key', key: 'ENTER' }, { timeout: 60 });
        return 'ok';
      } catch (error) {
        return api.describeError(error);
      }
    });
    assert.match(message, /Timeout/);
  } finally {
    await ctx.close();
  }
});

function executeEvents() {
  return mock.requests.filter((item) => item.route === 'execute' && item.action);
}

test('jeda antar aksi: GUI+R 600 ms, Companion 400 ms, ENTER pembuka aplikasi 1200 ms, lainnya 150 ms', async () => {
  const ctx = await openPage({
    chatActions: [
      { cmd: 'combo', keys: ['GUI', 'R'] },
      { cmd: 'type', text: 'notepad' },
      { cmd: 'key', key: 'ENTER' },
      { cmd: 'type', text: 'halo' },
    ],
  }, {});
  try {
    const { page } = ctx;
    await waitConnected(page);
    await sendPrompt(page, 'buka notepad lalu ketik halo');

    await page.waitForFunction(
      () => document.getElementById('chatLog')?.textContent.includes('type "halo" - OK'),
      null,
      { timeout: 10000 },
    );

    const events = executeEvents();
    assert.equal(events.length, 4);
    const gaps = events.slice(1).map((item, index) => item.at - events[index].at);
    assert.ok(gaps[0] >= 550, `jeda combo->type terlalu pendek: ${gaps[0]} ms`);
    assert.ok(gaps[1] >= 130, `jeda type->enter terlalu pendek: ${gaps[1]} ms`);
    assert.ok(gaps[2] >= 1100, `jeda enter->type terlalu pendek: ${gaps[2]} ms`);
  } finally {
    await ctx.close();
  }
});

test('jeda setelah hotkey Companion CTRL+ALT+J minimal 400 ms', async () => {
  const ctx = await openPage({
    chatActions: [
      { cmd: 'combo', keys: ['CTRL', 'ALT', 'J'] },
      { cmd: 'type', text: 'open laragon' },
      { cmd: 'key', key: 'ENTER' },
    ],
  }, {});
  try {
    const { page } = ctx;
    await waitConnected(page);
    await sendPrompt(page, 'buka laragon lewat companion');

    await page.waitForFunction(
      () => document.getElementById('chatLog')?.textContent.includes('type "open laragon" - OK'),
      null,
      { timeout: 10000 },
    );

    const events = executeEvents();
    assert.equal(events.length, 3);
    const gaps = events.slice(1).map((item, index) => item.at - events[index].at);
    assert.ok(gaps[0] >= 350, `jeda hotkey Companion->type terlalu pendek: ${gaps[0]} ms`);
    assert.ok(gaps[1] >= 130, `jeda type->enter terlalu pendek: ${gaps[1]} ms`);
  } finally {
    await ctx.close();
  }
});

test('aksi gagal (ok:false) menghentikan antrean', async () => {
  const ctx = await openPage({
    executeFailAt: 2,
    chatActions: [
      { cmd: 'media', key: 'VOL_UP' },
      { cmd: 'media', key: 'VOL_DOWN' },
      { cmd: 'media', key: 'MUTE' },
    ],
  }, {});
  try {
    const { page } = ctx;
    await waitConnected(page);
    await sendPrompt(page, 'tiga aksi media');

    await page.waitForFunction(
      () => document.getElementById('chatLog')?.textContent.includes('GAGAL'),
      null,
      { timeout: 10000 },
    );

    const events = executeEvents();
    assert.equal(events.length, 2);
    assert.deepEqual(events.map((item) => item.action.key), ['VOL_UP', 'VOL_DOWN']);
    assert.equal(events.some((item) => item.action.key === 'MUTE'), false);
  } finally {
    await ctx.close();
  }
});

test('voice note VN direkam lalu dikirim ke /api/voice cloud bridge', async () => {
  const ctx = await openPage(
    { chatReply: 'Membuka Laragon.', chatActions: [] },
    {},
    () => {
      window.__vnTest = { started: 0, stopped: 0 };
      class FakeUtterance { constructor(text) { this.text = text; } }
      window.SpeechSynthesisUtterance = FakeUtterance;
      Object.defineProperty(window, 'speechSynthesis', { configurable: true, value: { speak() {}, cancel() {}, getVoices() { return []; } } });
      class FakeRecorder {
        constructor(stream, options) { this.state = 'inactive'; this.mimeType = options?.mimeType || 'audio/webm'; this.ondataavailable = null; this.onstop = null; window.__vnTest.recorder = this; }
        start() { this.state = 'recording'; window.__vnTest.started += 1; }
        stop() { this.state = 'inactive'; window.__vnTest.stopped += 1; this.ondataavailable?.({ data: new Blob(['fake'], { type: this.mimeType }) }); this.onstop?.(); }
      }
      window.MediaRecorder = FakeRecorder;
      window.MediaRecorder.isTypeSupported = () => true;
      const stream = { getTracks: () => [{ stop() {} }] };
      Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia: async () => stream } });
    },
  );
  try {
    const { page } = ctx;
    await waitConnected(page);
    await page.locator('#vnBtn').click();
    await page.waitForFunction(() => window.__vnTest.started === 1);
    await page.locator('#vnBtn').click();
    await page.waitForFunction(() => window.__vnTest.stopped === 1);
    await page.waitForFunction(() => document.getElementById('chatLog')?.textContent.includes('Membuka Laragon.'), null, { timeout: 8000 });
    const voices = mock.requests.filter((item) => item.route === 'voice');
    const chats = mock.requests.filter((item) => item.route === 'chat');
    assert.equal(voices.length, 1);
    assert.equal(chats.length, 0);
    assert.equal(voices[0].size > 0, true);
  } finally {
    await ctx.close();
  }
});

test('voice: perintah suara dikirim dan jawaban dibacakan, TTS bisa dimatikan', async () => {
  const ctx = await openPage(
    { chatReply: 'Membuka Notepad.', chatActions: [] },
    {},
    () => {
      window.__voiceTest = { spoken: [], started: 0, canceled: 0 };
      class FakeUtterance {
        constructor(text) {
          this.text = text;
        }
      }
      window.SpeechSynthesisUtterance = FakeUtterance;
      Object.defineProperty(window, 'speechSynthesis', {
        configurable: true,
        value: {
          speak(utterance) {
            window.__voiceTest.spoken.push(utterance.text);
          },
          cancel() {
            window.__voiceTest.canceled += 1;
          },
          getVoices() {
            return [{ lang: 'id-ID', name: 'Fake Indonesia' }];
          },
        },
      });
      class FakeRecognition {
        start() {
          window.__voiceTest.started += 1;
          setTimeout(() => {
            this.onstart?.();
            const result = [{ transcript: 'buka notepad' }];
            result.isFinal = true;
            this.onresult?.({ resultIndex: 0, results: [result] });
            this.onend?.();
          }, 20);
        }

        stop() {
          this.onend?.();
        }
      }
      window.SpeechRecognition = FakeRecognition;
      delete window.webkitSpeechRecognition;
    },
  );

  try {
    const { page, errors } = ctx;
    await waitConnected(page);
    assert.equal(await page.locator('#ttsBtn').getAttribute('aria-pressed'), 'true');

    await page.locator('#micBtn').click();
    await page.waitForFunction(() => window.__voiceTest.started === 1);
    await page.waitForFunction(
      () => document.getElementById('chatLog')?.textContent.includes('Membuka Notepad.'),
      null,
      { timeout: 8000 },
    );
    await page.waitForFunction(
      () => window.__voiceTest.spoken.some((text) => text.includes('Membuka Notepad.')),
      null,
      { timeout: 8000 },
    );

    const chats = mock.requests.filter((item) => item.route === 'chat');
    assert.equal(chats.length, 1);
    assert.equal(chats[0].prompt, 'buka notepad');

    await page.locator('#ttsBtn').click();
    assert.equal(await page.locator('#ttsBtn').getAttribute('aria-pressed'), 'false');
    const spokenBefore = await page.evaluate(() => window.__voiceTest.spoken.length);

    await sendPrompt(page, 'Naikkan volume');
    for (let i = 0; i < 80; i += 1) {
      if (mock.requests.filter((item) => item.route === 'chat').length >= 2) break;
      await wait(100);
    }
    assert.equal(mock.requests.filter((item) => item.route === 'chat').length, 2);
    await wait(250);
    assert.equal(await page.evaluate(() => window.__voiceTest.spoken.length), spokenBefore);
    assert.deepEqual(errors, []);
  } finally {
    await ctx.close();
  }
});
