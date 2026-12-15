# Troubleshooting

Status: Langkah 3.5. Berisi temuan bridge/UI lokal. Masalah board belum diuji.

## UI

- Halaman polos atau tombol tidak bekerja: jalankan `npm run ui:build`, lalu
  cek Console browser untuk error modul JavaScript.
- Tidak ada request CDN: jika melihat URL `cdn.tailwindcss.com`, `unpkg`, atau
  `cdnjs`, build UI memakai markup lama; cek `index.html`.
- `AI Bridge: belum diatur`: isi Endpoint AI lengkap di Pengaturan.
- `AI Bridge: Offline` padahal bridge hidup: cek URL `/health`, firewall, dan
  apakah ponsel berada di jaringan yang sama.
- `ESP32: Disconnected`: cek IP (kosongkan jika UI dibuka dari ESP32), token
  ESP32, dan koneksi Wi-Fi.
- `HID off`: firmware hidup tetapi HID belum siap. Cek kabel USB ESP32 ke PC
  target; ini belum bisa diverifikasi tanpa board.
- 401: token ESP32 dan token bridge berbeda. Jangan memakai token bridge untuk
  `/api/execute`.
- `Payload terlalu besar`: body ESP32 dibatasi 2 KB; teks dibatasi 256 karakter.
- `Teks hanya boleh ASCII`: gunakan ASCII printable, newline, atau tab.
- Touchpad terasa tertinggal: UI sengaja mengakumulasi gerakan dan hanya
  mengirim satu request pada satu waktu. Naikkan sensitivitas atau periksa
  latency jaringan.
- Macro Terminal tidak membuka terminal: timing 600 ms belum diuji di Windows
  target; gunakan macro lain sementara.
- Test UI gagal: jalankan `npx playwright install chromium`, lalu
  `npm run ui:build` dan `npm run ui:test`.

## Bridge

- `LLM_API_KEY wajib...`: isi key/model untuk provider nyata, atau kembali ke
  `LLM_PROVIDER=mock`.
- `BRIDGE_TOKEN harus berbeda...`: gunakan token berbeda untuk bridge dan ESP32.
- Semua `/api/chat` 401: `BRIDGE_TOKEN` kosong atau token klien salah. `GET /health`
  tetap terbuka.
- 413: body melebihi `BRIDGE_BODY_LIMIT_BYTES` atau prompt melebihi
  `BRIDGE_MAX_PROMPT_CHARS`.
- 502 `llm_error`: provider gagal/timeout; periksa koneksi, model, dan key.
- 502 `invalid_llm_response`: model tidak mengembalikan JSON valid; coba ulang
  atau periksa system prompt.
- `npm test` gagal pada whitelist: `src/hid_whitelist.json` tidak sinkron dengan
  `hid_controller.cpp`/`config.h`.

## Firmware

- Build harus memakai path pio lengkap jika `pio` tidak ada di PATH.
- Tanpa `secrets.h`, build memakai fallback; API menolak token kosong.
- Upload/flash tidak dijalankan pada tahap ini.
