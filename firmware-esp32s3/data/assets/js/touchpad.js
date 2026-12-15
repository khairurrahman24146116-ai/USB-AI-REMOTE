// touchpad.js - satu request dalam satu waktu; delta selama request berjalan
// diakumulasi lalu dikirim setelah request sebelumnya selesai.
export function createTouchpad(options = {}) {
  const { pad, stat, getSensitivity, execute, onError } = options;
  if (!pad || typeof execute !== 'function') {
    throw new Error('Touchpad butuh elemen pad dan fungsi execute');
  }

  const TAP_THRESHOLD_PX = 8;
  let pendingX = 0;
  let pendingY = 0;
  let clickQueued = false;
  let running = false;
  let destroyed = false;
  let dragging = false;
  let activePointer = null;
  let lastX = 0;
  let lastY = 0;
  let moved = 0;
  let lastErrorAt = 0;

  function updateStat() {
    if (!stat) return;
    stat.textContent = `dx:${Math.round(pendingX)} dy:${Math.round(pendingY)}`;
  }

  function clampSensitivity(value) {
    const n = Number.parseFloat(value);
    if (!Number.isFinite(n)) return 2;
    return Math.min(4, Math.max(1, Math.round(n * 2) / 2));
  }

  function clampDelta(value) {
    return Math.max(-127, Math.min(127, value));
  }

  function isBusy(error) {
    return Boolean(error && error.code && String(error.code).split(':')[0] === 'busy');
  }

  function report(error) {
    if (!onError || isBusy(error)) return;
    const now = Date.now();
    if (now - lastErrorAt < 1800) return;
    lastErrorAt = now;
    onError(error);
  }

  function takeMove() {
    const dx = clampDelta(Math.round(pendingX));
    const dy = clampDelta(Math.round(pendingY));
    pendingX -= dx;
    pendingY -= dy;
    updateStat();
    return { dx, dy };
  }

  async function pump() {
    if (running || destroyed) return;
    running = true;
    try {
      while (!destroyed) {
        if (Math.abs(pendingX) >= 0.5 || Math.abs(pendingY) >= 0.5) {
          const { dx, dy } = takeMove();
          if (dx === 0 && dy === 0) continue;
          try {
            await execute({ cmd: 'mouse_move', dx, dy });
          } catch (error) {
            // Delta yang gagal (termasuk busy) dibuang agar antrean tidak macet.
            report(error);
          }
          continue;
        }

        if (clickQueued) {
          clickQueued = false;
          try {
            await execute({ cmd: 'mouse_click', button: 'left' });
          } catch (error) {
            report(error);
          }
          continue;
        }

        break;
      }
    } finally {
      running = false;
      if (!destroyed && (Math.abs(pendingX) >= 0.5 || Math.abs(pendingY) >= 0.5 || clickQueued)) {
        queueMicrotask(() => {
          void pump();
        });
      }
    }
  }

  function queueClick() {
    if (destroyed) return;
    clickQueued = true;
    void pump();
  }

  function onPointerDown(event) {
    if (dragging) return;
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    dragging = true;
    activePointer = event.pointerId;
    lastX = event.clientX;
    lastY = event.clientY;
    moved = 0;
    try {
      pad.setPointerCapture(event.pointerId);
    } catch {
      // Pointer capture tidak wajib; event tetap ditangani jika pointer berada di pad.
    }
    event.preventDefault();
  }

  function onPointerMove(event) {
    if (!dragging || event.pointerId !== activePointer) return;
    const dx = event.clientX - lastX;
    const dy = event.clientY - lastY;
    if (dx === 0 && dy === 0) return;

    lastX = event.clientX;
    lastY = event.clientY;
    moved += Math.hypot(dx, dy);

    const sensitivity = clampSensitivity(getSensitivity ? getSensitivity() : 2);
    pendingX += dx * sensitivity;
    pendingY += dy * sensitivity;
    updateStat();
    event.preventDefault();
    void pump();
  }

  function finishPointer(event, allowTap) {
    if (!dragging || (event.pointerId !== undefined && event.pointerId !== activePointer)) return;
    const shouldClick = allowTap && moved < TAP_THRESHOLD_PX;
    dragging = false;
    activePointer = null;
    try {
      if (event.pointerId !== undefined && pad.hasPointerCapture(event.pointerId)) {
        pad.releasePointerCapture(event.pointerId);
      }
    } catch {
      // Abaikan; pointer capture mungkin sudah dilepas browser.
    }
    if (shouldClick) queueClick();
  }

  function onPointerUp(event) {
    finishPointer(event, true);
  }

  function onPointerCancel(event) {
    finishPointer(event, false);
  }

  function onContextMenu(event) {
    event.preventDefault();
  }

  pad.addEventListener('pointerdown', onPointerDown, { passive: false });
  pad.addEventListener('pointermove', onPointerMove, { passive: false });
  pad.addEventListener('pointerup', onPointerUp);
  pad.addEventListener('pointercancel', onPointerCancel);
  pad.addEventListener('contextmenu', onContextMenu);
  window.addEventListener('pointerup', onPointerUp);
  window.addEventListener('pointercancel', onPointerCancel);

  function reset() {
    pendingX = 0;
    pendingY = 0;
    clickQueued = false;
    dragging = false;
    activePointer = null;
    moved = 0;
    updateStat();
  }

  function destroy() {
    destroyed = true;
    pad.removeEventListener('pointerdown', onPointerDown);
    pad.removeEventListener('pointermove', onPointerMove);
    pad.removeEventListener('pointerup', onPointerUp);
    pad.removeEventListener('pointercancel', onPointerCancel);
    pad.removeEventListener('contextmenu', onContextMenu);
    window.removeEventListener('pointerup', onPointerUp);
    window.removeEventListener('pointercancel', onPointerCancel);
    reset();
  }

  return {
    destroy,
    reset,
    flush() {
      void pump();
    },
    clickLeft: queueClick,
  };
}
