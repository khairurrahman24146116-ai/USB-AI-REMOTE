@echo off
REM upload_filesystem.bat - upload folder data/ ke LittleFS
REM JANGAN dijalankan tanpa izin. pio.exe dipanggil lewat path lengkap.
cd /d "%~dp0..\firmware-esp32s3"
"%USERPROFILE%\.platformio\penv\Scripts\pio.exe" run -t uploadfs
