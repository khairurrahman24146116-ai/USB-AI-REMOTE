# openclaw-bridge

Bridge Node.js/Express untuk USB AI Remote. Bridge menerima prompt dari HP,
memanggil LLM, lalu mengembalikan `{reply, actions}`. **HP yang meneruskan setiap
aksi ke ESP32; bridge tidak menghubungi ESP32.**

**Status Langkah 3.4:** bridge, parser, mock, dan test lokal sudah diimplementasikan.
Provider LLM nyata dan deployment serverless **belum diuji**.

## Alur

```
HP (Web UI)
  | POST /api/chat  {prompt, token}
  v
Bridge -- LLM provider (mock/openai/anthropic)
  | {reply, actions}  (aksi sudah divalidasi whitelist)
  v
HP -- POST /api/execute per aksi -- ESP32-S3 -- USB HID -- PC
```

Bridge tidak memanggil ESP32. `src/esp32_client.js` sengaja tidak dipakai.

## Menjalankan lokal

```powershell
cd openclaw-bridge
Copy-Item .env.example .env
npm install
npm start
```

Tanpa `LLM_API_KEY`, bridge otomatis memakai mode **MOCK** (tanpa network call).
Isi `BRIDGE_TOKEN` yang kuat. `BRIDGE_TOKEN` harus berbeda dari `ESP32_TOKEN`.

## Endpoint

### `GET /health`

Tanpa token. Respons: `{ "ok": true, "provider": "mock", "mock": true }`.

### `POST /api/voice`

Auth: `Authorization: Bearer <BRIDGE_TOKEN>`. Body: audio mentah (`audio/webm`, `audio/ogg`, `audio/mp4`, `audio/wav`, `audio/mpeg`, atau `application/octet-stream`) dengan batas `BRIDGE_AUDIO_LIMIT_BYTES`.

Respons sukses:

```json
{ "transcript": "buka notepad", "reply": "Membuka Notepad.", "actions": [] }
```

Error: `401 unauthorized`, `400 invalid_audio`, `400 unsupported_audio`, `413 payload_too_large`, `413 transcript_too_large`, `503 stt_not_configured`, `502 stt_error`, `502 transcript_empty`.

### `POST /api/chat`

Auth: `Authorization: Bearer <BRIDGE_TOKEN>` **atau** field `token` di body JSON.
UI dapat memakai `Content-Type: text/plain` agar tidak memicu preflight CORS.

Body:

```json
{ "prompt": "volume naik", "token": "opsional-jika-tidak-pakai-header" }
```

Respons sukses:

```json
{
  "reply": "Mode MOCK: 1 aksi disiapkan.",
  "actions": [{ "cmd": "media", "key": "VOL_UP" }]
}
```

Error: `401 unauthorized`, `400 invalid_prompt`, `413 prompt_too_large`,
`413 payload_too_large`, `400 invalid_json`, `502 llm_error`,
`502 invalid_llm_response`.

Aksi yang tidak ada di whitelist dibuang. Maksimal 10 aksi. Field tambahan dari
LLM tidak pernah diteruskan. Bridge tidak mencatat token, API key, atau body.
UI wajib menampilkan `reply` sebagai teks biasa (`textContent`), bukan HTML.

## Modul

| File | Tanggung jawab |
|---|---|
| `src/config.js` | Baca/validasi `.env`, token berbeda, batas |
| `src/security.js` | Bearer/body token, perbandingan constant-time |
| `src/hid_whitelist.json` | Sumber whitelist bridge |
| `src/whitelist.js` | Set/limit hasil parsing whitelist |
| `src/system_prompt.js` | Instruksi LLM dari whitelist yang sama |
| `src/llm_client.js` | Provider mock/openai/anthropic, timeout |
| `src/command_parser.js` | Validasi ketat `{reply, actions}` |
| `src/app.js` | Express app factory (lokal + serverless) |
| `src/server.js` | Listener lokal (`npm start`) |
| `src/esp32_client.js` | TIDAK DIPAKAI pada alur final |
| `api/chat.js` + `vercel.json` | Contoh entry serverless, belum diuji deploy |

## Test

```powershell
npm test
```

Test memakai `node --test` dan mode MOCK; tidak memanggil LLM atau ESP32.
`test/whitelist.test.js` membandingkan whitelist bridge dengan
`firmware-esp32s3/src/hid_controller.cpp` dan `config.h`.

## Mode MOCK

Contoh prompt: `volume naik`, `volume turun`, `mute`, `buka notepad`,
`ketik halo`, `tekan enter`, `combo ctrl c`, `klik kiri`, `scroll bawah`.
Teks `type` harus ASCII; non-ASCII ditolak.

## Serverless

`api/chat.js` dan `api/voice.js` mengekspor Express app yang sama. `vercel.json` merutekan request
ke fungsi tersebut. Ini **belum diuji deploy**; isi environment variable yang sama di platform (termasuk `STT_*` untuk VN).

## OpenClaw

`openclaw-skill/` adalah dokumentasi **non-resmi** dan tidak dipakai. Jangan
membangun plugin OpenClaw dari folder ini.
