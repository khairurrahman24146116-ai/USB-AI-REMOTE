// esp32_client.js - TIDAK DIPAKAI pada alur final Langkah 3.4.
//
// Alur final:
//   HP -> bridge /api/chat -> LLM -> {reply, actions} -> HP -> ESP32 /api/execute
//
// Bridge tidak boleh menghubungi ESP32. File ini dipertahankan hanya sebagai
// catatan mode jaringan lokal opsional dan tidak di-import oleh app/server.
'use strict';

module.exports = Object.freeze({
  UNUSED: true,
  reason: 'Alur final memakai HP sebagai penerus aksi ke ESP32; bridge tidak memanggil ESP32.',
});
