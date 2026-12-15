// local.js - pencocok perintah offline. Format aksi identik dengan bridge.
export const LOCAL_BADGE = 'Mode lokal (tanpa AI)';

const EXAMPLES = [
  'Kunci layar laptop',
  'Slide berikutnya / Slide sebelumnya',
  'Naikkan volume / Turunkan volume',
  'Mute / Play-Pause',
  'Buka terminal / Tampilkan desktop',
  'Screenshot layar',
  'Buka Notepad dan tulis halo dunia',
  'Buka browser dan cari berita hari ini',
];

export function localHelpText() {
  return [
    'Perintah belum dikenali di mode lokal.',
    'Contoh perintah yang didukung:',
    ...EXAMPLES.map((item) => `- ${item}`),
  ].join('\n');
}

function normalize(text) {
  return String(text ?? '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function toTypeText(raw) {
  let text = String(raw ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\x20-\x7E]/g, ' ');
  text = text.replace(/\s+/g, ' ').trim();
  if (!text) return '';
  return text.slice(0, 200).trim();
}

function openRun(app) {
  return [
    { cmd: 'combo', keys: ['GUI', 'R'] },
    { cmd: 'delay', ms: 600 },
    { cmd: 'type', text: app },
    { cmd: 'key', key: 'ENTER' },
  ];
}

function notepadActions(text) {
  const actions = openRun('notepad');
  if (text) {
    actions.push({ cmd: 'delay', ms: 1000 });
    actions.push({ cmd: 'type', text });
  }
  return actions;
}

function browserActions(query, app) {
  const actions = openRun(app);
  actions.push({ cmd: 'delay', ms: 1200 });
  actions.push({ cmd: 'combo', keys: ['CTRL', 'L'] });
  if (query) {
    actions.push({ cmd: 'type', text: query });
    actions.push({ cmd: 'key', key: 'ENTER' });
  }
  return actions;
}

function browserApp(name) {
  const value = String(name || '').toLowerCase();
  if (value === 'chrome') return 'chrome';
  if (value === 'firefox') return 'firefox';
  return 'msedge';
}

function matchNotepad(prompt) {
  let match = prompt.match(
    /^(?:buka|open)\s+(?:notepad|nota)\b(?:\s+(?:dan|lalu|terus|kemudian|and|then)\s+(?:tulis|ketik|type|write)\s+([\s\S]+))?$/i,
  );
  if (match) return { text: match[1] || '' };

  match = prompt.match(
    /^(?:tulis|ketik|type|write)\s+([\s\S]+?)\s+(?:di|ke|in|on)\s+(?:notepad|nota)\b\s*$/i,
  );
  if (match) return { text: match[1] || '' };

  return null;
}

function matchBrowser(prompt) {
  let match = prompt.match(
    /^(?:buka|open)\s+(browser|chrome|edge|firefox)\b(?:\s+(?:dan|lalu|terus|kemudian|and|then)\s+(?:cari|search|telusuri|google)\s+([\s\S]+))?$/i,
  );
  if (match) return { app: match[1], query: match[2] || '' };

  match = prompt.match(
    /^(?:cari|search|telusuri|google)\s+([\s\S]+?)\s+(?:di|on|in)\s+(?:browser|google|internet)\b\s*$/i,
  );
  if (match) return { app: 'browser', query: match[1] || '' };

  return null;
}

export function matchLocalCommand(rawPrompt) {
  const prompt = String(rawPrompt ?? '').trim();
  if (!prompt) return { matched: false, reply: localHelpText(), actions: [] };

  const demo = matchNotepad(prompt);
  if (demo) {
    const text = toTypeText(demo.text);
    if (demo.text && !text) {
      return {
        matched: true,
        reply: 'Teks berisi karakter non-ASCII. Mode lokal hanya bisa mengetik huruf Latin.',
        actions: notepadActions(''),
      };
    }
    return {
      matched: true,
      reply: text ? 'Notepad dibuka, lalu teks diketik.' : 'Notepad dibuka.',
      actions: notepadActions(text),
    };
  }

  const browser = matchBrowser(prompt);
  if (browser) {
    const query = toTypeText(browser.query);
    if (browser.query && !query) {
      return {
        matched: true,
        reply: 'Kata pencarian berisi karakter non-ASCII. Mode lokal hanya bisa mengetik huruf Latin.',
        actions: browserActions('', browserApp(browser.app)),
      };
    }
    return {
      matched: true,
      reply: query ? 'Browser dibuka, lalu pencarian dijalankan.' : 'Browser dibuka.',
      actions: browserActions(query, browserApp(browser.app)),
    };
  }

  const t = normalize(prompt);

  if (/\block\b|kunci (layar|pc|laptop|komputer|windows)/.test(t)) {
    return {
      matched: true,
      reply: 'Layar dikunci (GUI+L).',
      actions: [{ cmd: 'combo', keys: ['GUI', 'L'] }],
    };
  }

  if (/\b(slide|presentasi|presentation)\b/.test(t)) {
    if (/\b(sebelum|sebelumnya|prev|previous|mundur|balik|kembali|before)\b/.test(t)) {
      return {
        matched: true,
        reply: 'Slide sebelumnya (Left).',
        actions: [{ cmd: 'key', key: 'LEFT' }],
      };
    }
    if (/\b(berikut|berikutnya|selanjut|selanjutnya|next|maju|lanjut)\b/.test(t)) {
      return {
        matched: true,
        reply: 'Slide berikutnya (Right).',
        actions: [{ cmd: 'key', key: 'RIGHT' }],
      };
    }
  }

  if (/\bmute\b|\bunmute\b|bisukan|matikan suara|senyapkan|nyalakan suara/.test(t)) {
    return {
      matched: true,
      reply: 'Mute/toggle audio (MUTE).',
      actions: [{ cmd: 'media', key: 'MUTE' }],
    };
  }

  const aboutVolume = /\b(volume|suara|audio)\b/.test(t);
  if (aboutVolume && /\b(naik|naikkan|up|tambah|tambahkan|tinggi|tinggikan|besar|besarkan|keraskan|louder)\b/.test(t)) {
    return {
      matched: true,
      reply: 'Volume dinaikkan (VOL_UP).',
      actions: [{ cmd: 'media', key: 'VOL_UP' }],
    };
  }
  if (aboutVolume && /\b(turun|turunkan|down|kurangi|rendah|rendahkan|kecil|kecilkan|pelan|quieter)\b/.test(t)) {
    return {
      matched: true,
      reply: 'Volume diturunkan (VOL_DOWN).',
      actions: [{ cmd: 'media', key: 'VOL_DOWN' }],
    };
  }

  if (/\bplay\s*pause\b|\bpause\b|\bplay\b|\bjeda\b|\bputar\b|\blanjutkan\b|\bmusik\b|\blagu\b|\bmedia\b/.test(t)) {
    return {
      matched: true,
      reply: 'Play/Pause (PLAY_PAUSE).',
      actions: [{ cmd: 'media', key: 'PLAY_PAUSE' }],
    };
  }

  if (/\bterminal\b|\bcmd\b|command prompt|\bpowershell\b/.test(t)) {
    const shell = /\bpowershell\b/.test(t) ? 'powershell' : 'cmd';
    return {
      matched: true,
      reply: `Terminal dibuka lewat Win+R (${shell}).`,
      actions: openRun(shell),
    };
  }

  if (/\bdesktop\b|show desktop|tampilkan desktop|minim\w* semua|sembunyikan jendela|hide windows/.test(t)) {
    return {
      matched: true,
      reply: 'Desktop ditampilkan (GUI+D).',
      actions: [{ cmd: 'combo', keys: ['GUI', 'D'] }],
    };
  }

  if (/\bscreenshot\b|screen shot|tangkapan layar/.test(t)) {
    return {
      matched: true,
      reply: 'Screenshot dimulai (GUI+Shift+S).',
      actions: [{ cmd: 'combo', keys: ['GUI', 'SHIFT', 'S'] }],
    };
  }

  return { matched: false, reply: localHelpText(), actions: [] };
}
