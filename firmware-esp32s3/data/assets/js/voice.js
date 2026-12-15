// voice.js - input suara (Web Speech API) dan output TTS untuk mode voice command.
const TTS_STORAGE_KEY = 'usbAiRemote.voiceReplies';
const DEFAULT_LANG = 'id-ID';
const MAX_SPEECH_CHARS = 600;

function storageGet(key) {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function storageSet(key, value) {
  try {
    window.localStorage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

export function isSpeechInputSupported() {
  return Boolean(window.SpeechRecognition || window.webkitSpeechRecognition);
}

export function isSpeechOutputSupported() {
  return Boolean(window.speechSynthesis && window.SpeechSynthesisUtterance);
}

export function voiceRepliesEnabled() {
  return storageGet(TTS_STORAGE_KEY) !== '0';
}

export function speechInputHint() {
  if (!window.isSecureContext) {
    return 'Mikrofon browser butuh HTTPS/localhost. Di UI ESP32 (http), pakai voice typing PC (Win+H) atau akses lewat HTTPS.';
  }
  return 'Tekan mikrofon lalu ucapkan perintah.';
}

export function describeSpeechError(code) {
  switch (String(code || '')) {
    case 'not-allowed':
    case 'service-not-allowed':
      return 'Izin mikrofon ditolak. Buka via HTTPS/localhost dan izinkan mikrofon di browser.';
    case 'audio-capture':
      return 'Mikrofon tidak terdeteksi. Periksa perangkat input di sistem.';
    case 'network':
      return 'Layanan pengenal suara tidak bisa dihubungi. Periksa koneksi internet.';
    case 'no-speech':
      return 'Tidak ada suara terdeteksi. Coba lagi lebih dekat ke mikrofon.';
    case 'aborted':
      return 'Input suara dibatalkan.';
    default:
      return `Voice error${code ? ` (${code})` : ''}.`;
  }
}

export function createSpeechInput({
  lang = DEFAULT_LANG,
  onTranscript,
  onStart,
  onEnd,
  onError,
} = {}) {
  const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!Recognition) return null;

  const recognition = new Recognition();
  recognition.lang = lang;
  recognition.interimResults = false;
  recognition.continuous = false;
  recognition.maxAlternatives = 1;

  let listening = false;
  let transcript = '';

  recognition.onstart = () => {
    listening = true;
    onStart?.();
  };

  recognition.onresult = (event) => {
    const results = event?.results || [];
    let text = '';
    for (let i = event?.resultIndex || 0; i < results.length; i += 1) {
      if (results[i]?.isFinal) {
        text += results[i][0]?.transcript || '';
      }
    }
    transcript = (text || results[0]?.[0]?.transcript || '').trim();
    if (transcript) onTranscript?.(transcript);
  };

  recognition.onerror = (event) => {
    listening = false;
    onError?.(describeSpeechError(event?.error), event?.error);
  };

  recognition.onend = () => {
    listening = false;
    const value = transcript;
    transcript = '';
    onEnd?.(value);
  };

  function start() {
    if (listening) return false;
    transcript = '';
    try {
      recognition.start();
      return true;
    } catch {
      listening = false;
      onError?.('Voice gagal dimulai.', 'start_failed');
      return false;
    }
  }

  function stop() {
    if (!listening) return;
    try {
      recognition.stop();
    } catch {
      // Abaikan; onend/onerror akan mereset status.
    }
  }

  function toggle() {
    if (listening) {
      stop();
      return false;
    }
    return start();
  }

  return {
    start,
    stop,
    toggle,
    isListening: () => listening,
  };
}

function cleanSpeechText(text) {
  return String(text ?? '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/[*_#>~|]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_SPEECH_CHARS);
}

export function createSpeechOutput({ lang = DEFAULT_LANG } = {}) {
  const synth = window.speechSynthesis;
  const Utterance = window.SpeechSynthesisUtterance;
  const supported = Boolean(synth && Utterance);
  let enabled = supported && voiceRepliesEnabled();

  function pickVoice() {
    if (!synth?.getVoices) return null;
    const voices = synth.getVoices() || [];
    const lower = lang.toLowerCase();
    return voices.find((voice) => String(voice.lang || '').toLowerCase() === lower)
      || voices.find((voice) => String(voice.lang || '').toLowerCase().startsWith('id'))
      || null;
  }

  function cancel() {
    if (!supported) return;
    try {
      synth.cancel();
    } catch {
      // Abaikan.
    }
  }

  function speak(text) {
    if (!enabled || !supported) return false;
    const clean = cleanSpeechText(text);
    if (!clean) return false;

    try {
      synth.cancel();
      const utterance = new Utterance(clean);
      utterance.lang = lang;
      utterance.rate = 1;
      utterance.pitch = 1;
      const voice = pickVoice();
      if (voice) utterance.voice = voice;
      synth.speak(utterance);
      return true;
    } catch {
      return false;
    }
  }

  function setEnabled(value) {
    enabled = supported && Boolean(value);
    storageSet(TTS_STORAGE_KEY, enabled ? '1' : '0');
    if (!enabled) cancel();
    return enabled;
  }

  return {
    supported,
    speak,
    cancel,
    setEnabled,
    isEnabled: () => enabled,
  };
}


export function isRecordingSupported() {
  return Boolean(navigator.mediaDevices?.getUserMedia && window.MediaRecorder);
}

function pickAudioMime() {
  const candidates = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus', 'audio/mp4'];
  if (!window.MediaRecorder?.isTypeSupported) return '';
  return candidates.find((type) => MediaRecorder.isTypeSupported(type)) || '';
}

export function createVoiceRecorder({ maxMs = 60000, onStart, onStop, onError } = {}) {
  let recorder = null;
  let stream = null;
  let chunks = [];
  let timer = null;
  let startedAt = 0;

  function cleanup() {
    if (timer) { clearTimeout(timer); timer = null; }
    if (stream) {
      for (const track of stream.getTracks()) {
        try { track.stop(); } catch {}
      }
      stream = null;
    }
    recorder = null;
    chunks = [];
  }

  async function start() {
    if (recorder) return false;
    if (!isRecordingSupported()) {
      onError?.('Perekaman audio tidak didukung browser ini.', 'unsupported');
      return false;
    }
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    } catch (error) {
      const name = error?.name || '';
      if (name === 'NotAllowedError' || name === 'SecurityError') onError?.('Izin mikrofon ditolak. VN butuh HTTPS/localhost.', 'not-allowed');
      else if (name === 'NotFoundError') onError?.('Mikrofon tidak ditemukan.', 'audio-capture');
      else onError?.('Gagal membuka mikrofon.', name || 'mic_error');
      cleanup();
      return false;
    }
    const mimeType = pickAudioMime();
    try {
      recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
    } catch {
      onError?.('MediaRecorder gagal dimulai.', 'recorder_error');
      cleanup();
      return false;
    }
    chunks = [];
    recorder.ondataavailable = (event) => {
      if (event.data && event.data.size > 0) chunks.push(event.data);
    };
    recorder.onerror = () => {
      onError?.('Perekaman gagal.', 'recorder_error');
      cleanup();
    };
    recorder.onstop = () => {
      const durationMs = Date.now() - startedAt;
      const blob = new Blob(chunks, { type: recorder?.mimeType || mimeType || 'audio/webm' });
      cleanup();
      onStop?.(blob, durationMs);
    };
    startedAt = Date.now();
    try {
      recorder.start();
    } catch {
      onError?.('Perekaman gagal dimulai.', 'recorder_error');
      cleanup();
      return false;
    }
    onStart?.();
    timer = setTimeout(() => stop(), maxMs);
    return true;
  }

  function stop() {
    if (!recorder) return false;
    try {
      if (recorder.state !== 'inactive') recorder.stop();
    } catch {
      cleanup();
    }
    return true;
  }

  return {
    start,
    stop,
    isRecording: () => Boolean(recorder && recorder.state === 'recording'),
  };
}
