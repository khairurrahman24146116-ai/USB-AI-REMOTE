# Arsitektur

Status: Langkah 3.5 (UI dimigrasikan dan diuji dengan mock server).
Provider LLM nyata, ponsel nyata, dan pengujian di board belum dilakukan.

## Alur final

```
HP / Web UI
  |  POST /api/chat  { prompt, token }
  |  Authorization: Bearer <BRIDGE_TOKEN> (atau token di body)
  v
Bridge Node.js
  |  system prompt + prompt pengguna
  v
LLM provider (mock / openai / anthropic, provider-agnostik)
  |  teks JSON: { reply, actions }
  v
Bridge: validasi ketat whitelist
  |  { reply, actions }  (maksimal 10 aksi; field asing dibuang)
  v
HP / Web UI
  |  POST /api/execute per aksi, Bearer <ESP32_TOKEN>
  v
ESP32-S3 N16R8
  |  USB HID keyboard/mouse
  v
Laptop / PC target
```

**Bridge tidak menghubungi ESP32.** `src/esp32_client.js` dipertahankan hanya
sebagai catatan mode jaringan lokal opsional dan tidak di-import oleh app/server.

## Batas kepercayaan dan token

| Jalur | Token | Catatan |
|---|---|---|
| HP -> bridge | `BRIDGE_TOKEN` | Header Bearer atau field `token` body; constant-time |
| HP -> ESP32 | `ESP32_TOKEN` | Header Bearer; constant-time di firmware |
| Bridge -> LLM | `LLM_API_KEY` | Hanya di `.env`/environment; tidak pernah dilog |

`BRIDGE_TOKEN` wajib berbeda dari `ESP32_TOKEN`; bridge menolak start jika sama.
Token kosong di bridge membuat semua `/api/chat` menjadi 401. Firmware juga
menolak semua request API jika `API_TOKEN` kosong.

## Tanggung jawab

- **Firmware ESP32-S3:** Wi-Fi STA + AP fallback, HTTP API, autentikasi,
  LittleFS untuk UI, dan USB HID. Firmware tidak tahu apa pun tentang AI.
- **Bridge:** memanggil LLM, menyusun system prompt dari whitelist, memvalidasi
  output, dan mengembalikan aksi aman. Bridge tidak menyentuh HID dan tidak
  memanggil ESP32.
- **HP/Web UI:** mengirim prompt ke bridge, menampilkan `reply`, lalu mengirim
  setiap aksi ke `/api/execute` ESP32 secara berurutan. UI juga punya macro dan
  touchpad yang langsung ke ESP32 tanpa bridge.
- **LLM:** hanya mengusulkan JSON. Output LLM tidak pernah dipercaya mentah.

## Web UI

UI statis dilayani dari LittleFS: `data/index.html`, `assets/css`, dan
`assets/js`. Tidak ada CDN; Tailwind dibangun dengan CLI dan ikon Lucide disalin
ke sprite inline oleh `tools/build-icons.js`.

- Status: `GET /api/status`; pill Connected hanya jika `ok:true && hid:true`.
- Aksi: satu `POST /api/execute` per aksi, field `cmd` sesuai firmware.
- Macro: langsung ke ESP32, retry sekali saat `busy`.
- Touchpad: maksimal satu request aktif; delta diakumulasi setelah request
  sebelumnya selesai; `busy` dibuang.
- Chat: hanya bridge yang memanggil LLM; UI meneruskan aksi tervalidasi.
- Token: field ESP32 dan bridge terpisah, disimpan di localStorage browser.
- Panduan lengkap: `docs/UI_GUIDE.md`.

## Whitelist dan validasi

Sumber kebenaran HID adalah firmware (`hid_controller.cpp` dan `config.h`).
Bridge menyimpan salinan di `src/hid_whitelist.json`; `test/whitelist.test.js`
membandingkan keduanya agar tidak menyimpang.

Yang diizinkan:

- `cmd`: `key`, `combo`, `type`, `media`, `mouse_move`, `mouse_click`,
  `mouse_scroll`.
- Tombol: modifier, navigasi, F1-F12, A-Z, 0-9.
- Media: `PLAY_PAUSE`, `MUTE`, `VOL_UP`, `VOL_DOWN`, `NEXT`, `PREV` (field `key`).
- Mouse: `left`, `right`, `middle`.
- Batas: 10 aksi, 256 karakter `type`, 6 tombol `combo`, rentang mouse -127..127.

Parser bridge:

1. Menerima JSON mentah/fenced/prose dari LLM dan mengambil objek JSON.
2. Menyaring setiap aksi; aksi tidak valid dibuang.
3. Menormalkan nama tombol/button dan membuang field asing.
4. Menolak teks non-ASCII untuk `type`.
5. Mengembalikan hanya `{reply, actions}`; teks mentah LLM tidak diteruskan.

## Keamanan bridge

- CORS aktif; body limit ketat (default 16 KiB); prompt maksimum 4000 karakter.
- Perbandingan token constant-time.
- `BRIDGE_TOKEN` dan `ESP32_TOKEN` tidak boleh sama.
- Log hanya provider/status error dan jumlah aksi yang dibuang. Token, API key,
  prompt, dan body tidak pernah dicatat.
- Error body parser tidak menampilkan isi body (bisa berisi token).
- `GET /health` tidak memerlukan token dan tidak membocorkan secret.
- UI wajib menampilkan `reply` sebagai teks biasa (`textContent`), bukan HTML.

## Mode MOCK

Tanpa `LLM_API_KEY`, `LLM_PROVIDER=mock` memakai aturan lokal untuk mengubah
contoh prompt menjadi aksi. Tidak ada network call. Mode ini dipakai test dan
pengembangan UI. Mode nyata memakai `openai` (termasuk endpoint kompatibel) atau
`anthropic`; keduanya belum diuji dengan API key nyata.

## Serverless

`src/app.js` adalah factory tanpa `listen`. `src/server.js` dipakai lokal.
`api/chat.js` mengekspor app yang sama untuk fungsi serverless (contoh Vercel).
`vercel.json` merutekan request ke fungsi tersebut. Deployment **belum diuji**
dan tidak dilakukan pada langkah ini.

## Mode offline / lokal opsional

UI dapat memanggil `/api/execute` ESP32 langsung untuk macro dan touchpad tanpa
LLM. Ini bukan alur AI final dan tidak melibatkan bridge.
