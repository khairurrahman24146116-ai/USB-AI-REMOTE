# USB AI Remote

Sistem kendali komputer lewat smartphone: **ESP32-S3 N16R8** sebagai USB HID
(keyboard + mouse), **bridge Node.js** yang memanggil LLM, dan **Web UI mobile**
yang dilayani dari LittleFS ESP32.

**Status: Langkah 3.5 (UI dimigrasikan dan diuji dengan mock server).** Firmware
berhasil dibuild tetapi belum diuji di board. Provider LLM nyata, ponsel nyata,
dan deployment serverless belum diuji. Upload LittleFS tidak dijalankan.

## Arsitektur

```
HP / Web UI
  | POST /api/chat {prompt, token}
  v
Bridge -- LLM (mock/openai/anthropic)
  | {reply, actions} tervalidasi
  v
HP -- POST /api/execute per aksi -- ESP32-S3 -- USB HID -- PC
```

Bridge **tidak** menghubungi ESP32. HP adalah penerus aksi ke ESP32.

## Folder

| Folder | Fungsi |
|---|---|
| `firmware-esp32s3/` | Firmware PlatformIO: Wi-Fi, API server, USB HID, UI LittleFS |
| `openclaw-bridge/` | Bridge LLM + parser + test `node --test` |
| `test/` | Mock server + test Playwright UI + screenshot |
| `tools/` | Build Tailwind dan sprite ikon lokal |
| `docs/` | Arsitektur, API, panduan UI, instalasi, troubleshooting |
| `scripts/` | Skrip `.bat` build/monitor (tanpa upload otomatis) |

## Menjalankan bridge (MOCK)

```powershell
cd openclaw-bridge
Copy-Item .env.example .env
npm install
npm test
npm start
```

Tanpa `LLM_API_KEY`, bridge memakai mode MOCK. Isi `BRIDGE_TOKEN` yang kuat dan
pastikan berbeda dari `ESP32_TOKEN`. Jangan commit `.env`.

## Build dan test UI

```powershell
npm install
npx playwright install chromium
npm run ui:build
npm run ui:test
```

UI memakai aset lokal di `firmware-esp32s3/data/` (tanpa CDN). Untuk mencoba
manual dengan mock server:

```powershell
npm run ui:serve
```

Buka `http://127.0.0.1:4173/`, isi Endpoint AI
`http://127.0.0.1:4173/api/chat`, token ESP32 `test-esp-token`, token bridge
`test-bridge-token`. Mock ini bukan firmware/bridge nyata. Detail:
`docs/UI_GUIDE.md` dan `test/README.md`.

## Build firmware

```powershell
& "C:\Users\SHANKSYIEMAN\.platformio\penv\Scripts\pio.exe" run
```

Jalankan dari `firmware-esp32s3/`. **Jangan upload/flash** sebelum checkpoint
disetujui. `src/secrets.h` perlu dibuat dari `secrets.example.h` untuk token dan
Wi-Fi nyata.

## Aturan project

- Tidak ada API key/token/Wi-Fi password di source code.
- `BRIDGE_TOKEN` (HP ke bridge) dan `ESP32_TOKEN` (HP ke ESP32) harus berbeda.
- Output LLM tidak pernah dipercaya mentah; bridge memvalidasi whitelist.
- Test lokal memakai MOCK; tidak memanggil LLM atau ESP32.
- Dokumentasi status ada di `docs/PROJECT_STRUCTURE.md`.
