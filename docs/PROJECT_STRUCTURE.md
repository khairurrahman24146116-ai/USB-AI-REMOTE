# Struktur Project

Status per Langkah 3.5. "Belum diuji" berarti kode/tes lokal ada, tetapi belum
dijalankan di board, browser ponsel, atau provider nyata.

| Path | Status |
|---|---|
| `README.md`, `.gitignore`, `package.json` | ada; root hanya untuk tool UI |
| `package-lock.json` | lock Tailwind, Playwright, Lucide |
| `firmware-esp32s3/platformio.ini` | pinned; build sukses |
| `firmware-esp32s3/src/hid_controller.*` | Langkah 3.2; build sukses, belum diuji board |
| `firmware-esp32s3/src/wifi_manager.*` | Langkah 3.3; build sukses, belum diuji board |
| `firmware-esp32s3/src/api_server.*` | Langkah 3.3; build sukses, belum diuji board |
| `firmware-esp32s3/src/config.h` | konstanta + fallback secret |
| `firmware-esp32s3/src/secrets.h` | belum dibuat pengguna; build memakai fallback |
| `firmware-esp32s3/data/index.html` | UI Langkah 3.5; split aset lokal |
| `firmware-esp32s3/data/assets/css/*` | Tailwind hasil build + app.css |
| `firmware-esp32s3/data/assets/js/*` | settings, api, ui, macros, touchpad, app |
| `firmware-esp32s3/data/README.md` | catatan folder LittleFS |
| `tools/build-icons.js` | sprite ikon Lucide lokal |
| `tools/tailwind.config.js`, `tools/tailwind.input.css` | build CSS tanpa CDN |
| `test/mock-server.js` | mock ESP32 + bridge untuk browser |
| `test/ui.test.js` | 10 test Playwright + screenshot |
| `test/screenshots/*` | hasil screenshot test |
| `openclaw-bridge/src/*` | Langkah 3.4; 50 test lokal lulus (MOCK + stub provider) |
| `openclaw-bridge/test/*` | parser, security, config, mock, app, sinkron whitelist |
| `openclaw-bridge/api/chat.js`, `vercel.json` | contoh serverless; belum diuji deploy |
| `openclaw-bridge/openclaw-skill/*` | non-resmi, tidak dipakai |
| `docs/*` | arsitektur/API/UI/instalasi/troubleshooting |
| `scripts/*.bat` | memakai path pio penuh; upload tidak dijalankan |

## Root tooling

Root `package.json` bukan bagian runtime firmware/bridge. Isinya hanya perintah
build/test UI:

- `npm run ui:icons` - tulis sprite ke `index.html`
- `npm run ui:css` - Tailwind CLI ke `data/assets/css/tailwind.css`
- `npm run ui:build` - ikon + CSS
- `npm run ui:serve` - mock server di port 4173
- `npm run ui:test` - Playwright headless + screenshot

`node_modules/` dan hasil build tidak di-commit. File `data/assets/css/tailwind.css`
perlu dibangun ulang setelah kelas Tailwind berubah.
