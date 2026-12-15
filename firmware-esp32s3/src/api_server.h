// api_server.h - HTTP API + file statis LittleFS.
#pragma once
#include <Arduino.h>

// Jalankan server: GET /api/status, POST /api/execute (Bearer), serve data/ dari LittleFS.
bool apiBegin();
