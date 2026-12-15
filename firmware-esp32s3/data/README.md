# data/

Folder ini di-upload ke LittleFS dan dilayani oleh ESP32 (`pio run -t uploadfs`).

- `index.html` - Web UI (Langkah 3.5)
- `assets/css/app.css` - gaya non-Tailwind
- `assets/css/tailwind.css` - hasil Tailwind CLI lokal
- `assets/js/` - modul UI (settings, api, ui, macros, touchpad, local, app)
- `assets/icons/` - placeholder; ikon utama disimpan inline di `index.html`

Build ulang CSS/ikon dari root project:

```powershell
npm run ui:build
```

Tidak ada aset CDN. Jangan jalankan uploadfs tanpa izin.
