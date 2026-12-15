// macros.js - macro satu/lebih aksi. Field mengikuti firmware: cmd.
import { isBusy, sleep } from './api.js';

export const MACROS = [
  {
    id: 'copy',
    label: 'Copy',
    sub: 'Ctrl+C',
    icon: 'copy',
    actions: [{ cmd: 'combo', keys: ['CTRL', 'C'] }],
  },
  {
    id: 'paste',
    label: 'Paste',
    sub: 'Ctrl+V',
    icon: 'clipboard-paste',
    actions: [{ cmd: 'combo', keys: ['CTRL', 'V'] }],
  },
  {
    id: 'undo',
    label: 'Undo',
    sub: 'Ctrl+Z',
    icon: 'undo-2',
    actions: [{ cmd: 'combo', keys: ['CTRL', 'Z'] }],
  },
  {
    id: 'save',
    label: 'Save',
    sub: 'Ctrl+S',
    icon: 'save',
    actions: [{ cmd: 'combo', keys: ['CTRL', 'S'] }],
  },
  {
    id: 'newtab',
    label: 'New Tab',
    sub: 'Ctrl+T',
    icon: 'square-plus',
    actions: [{ cmd: 'combo', keys: ['CTRL', 'T'] }],
  },
  {
    id: 'closetab',
    label: 'Close Tab',
    sub: 'Ctrl+W',
    icon: 'x',
    actions: [{ cmd: 'combo', keys: ['CTRL', 'W'] }],
  },
  {
    id: 'alttab',
    label: 'Alt+Tab',
    sub: 'Switch',
    icon: 'app-window',
    actions: [{ cmd: 'combo', keys: ['ALT', 'TAB'] }],
  },
  {
    id: 'desk',
    label: 'Desktop',
    sub: 'Win+D',
    icon: 'monitor',
    actions: [{ cmd: 'combo', keys: ['GUI', 'D'] }],
  },
  {
    id: 'lock',
    label: 'Lock PC',
    sub: 'Win+L',
    icon: 'lock',
    actions: [{ cmd: 'combo', keys: ['GUI', 'L'] }],
  },
  {
    id: 'term',
    label: 'Terminal',
    sub: 'Win+R cmd',
    icon: 'terminal',
    actions: [
      { cmd: 'combo', keys: ['GUI', 'R'] },
      { cmd: 'delay', ms: 600 },
      { cmd: 'type', text: 'cmd' },
      { cmd: 'key', key: 'ENTER' },
    ],
  },
  {
    id: 'play',
    label: 'Play/Pause',
    sub: 'Media',
    icon: 'play',
    actions: [{ cmd: 'media', key: 'PLAY_PAUSE' }],
  },
  {
    id: 'mute',
    label: 'Mute',
    sub: 'Audio',
    icon: 'volume-x',
    actions: [{ cmd: 'media', key: 'MUTE' }],
  },
  {
    id: 'vup',
    label: 'Volume +',
    sub: 'Up',
    icon: 'volume-2',
    actions: [{ cmd: 'media', key: 'VOL_UP' }],
  },
  {
    id: 'vdn',
    label: 'Volume -',
    sub: 'Down',
    icon: 'volume-1',
    actions: [{ cmd: 'media', key: 'VOL_DOWN' }],
  },
  {
    id: 'next',
    label: 'Next Slide',
    sub: 'Right',
    icon: 'arrow-right',
    actions: [{ cmd: 'key', key: 'RIGHT' }],
  },
  {
    id: 'prev',
    label: 'Prev Slide',
    sub: 'Left',
    icon: 'arrow-left',
    actions: [{ cmd: 'key', key: 'LEFT' }],
  },
  {
    id: 'screenshot',
    label: 'Screenshot',
    sub: 'Win+Shift+S',
    icon: 'camera',
    actions: [{ cmd: 'combo', keys: ['GUI', 'SHIFT', 'S'] }],
  },
  {
    id: 'taskmgr',
    label: 'Task Manager',
    sub: 'Ctrl+Shift+Esc',
    icon: 'activity',
    actions: [{ cmd: 'combo', keys: ['CTRL', 'SHIFT', 'ESC'] }],
  },
];

export async function runMacro(macro, execute) {
  if (!macro || !Array.isArray(macro.actions)) {
    throw new Error('Macro tidak valid');
  }

  for (let i = 0; i < macro.actions.length; i += 1) {
    const action = macro.actions[i];
    if (action.cmd === 'delay') {
      const ms = Math.min(3000, Math.max(0, Number(action.ms) || 0));
      await sleep(ms);
      continue;
    }

    try {
      await execute(action);
    } catch (error) {
      if (!isBusy(error)) throw error;
      await sleep(300);
      await execute(action);
    }

    if (i < macro.actions.length - 1) await sleep(120);
  }
}
