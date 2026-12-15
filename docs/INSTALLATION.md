# Instalasi

Status: Langkah 3.5. Firmware sudah dibuild; bridge dan UI diuji lokal
(MOCK). Board, ponsel nyata, provider LLM nyata, dan deployment belum diuji.

Prasyarat: PlatformIO, Node.js >= 18, kabel USB ke ESP32-S3.

## Firmware

1. Salin `firmware-esp32s3/src/secrets.example.h` menjadi `secrets.h`.
2. Isi Wi-Fi dan `API_TOKEN`; jangan commit `secrets.h`.
3. Build dari `firmware-esp32s3/`:

```powershell
& "$env:USERPROFILE\.platformio\penv\Scripts\pio.exe" run
```

Jangan upload/flash sebelum checkpoint disetujui.

## Bridge

1. `cd openclaw-bridge`
2. `Copy-Item .env.example .env`
3. Isi `BRIDGE_TOKEN` (berbeda dari `ESP32_TOKEN`). Biarkan `LLM_PROVIDER=mock`
   untuk mode tanpa network, atau isi provider/model/API key untuk mode nyata.
4. `npm install`
5. `npm test`
6. `npm start`

Lihat `openclaw-bridge/README.md` untuk endpoint dan mode MOCK.

## UI

UI ada di `firmware-esp32s3/data/` dan memakai aset lokal. Dari root project:

```powershell
npm install
npx playwright install chromium
npm run ui:build
npm run ui:test
```

`npm run ui:build` menulis sprite ikon ke `index.html` dan CSS Tailwind ke
`firmware-esp32s3/data/assets/css/tailwind.css`. Ulangi setelah mengubah markup
atau kelas Tailwind di JavaScript.

Untuk mencoba tanpa board:

```powershell
npm run ui:serve
```

Buka `http://127.0.0.1:4173/` di komputer yang sama, lalu isi:

- ESP IP: kosong
- Endpoint AI: `http://127.0.0.1:4173/api/chat`
- Token ESP32: `test-esp-token`
- Token Bridge: `test-bridge-token`

Mock ini hanya untuk browser lokal; bukan firmware dan bukan bridge nyata.
Upload LittleFS atau flash firmware tidak dijalankan pada langkah ini. Lihat
`docs/UI_GUIDE.md` dan `test/README.md`.
