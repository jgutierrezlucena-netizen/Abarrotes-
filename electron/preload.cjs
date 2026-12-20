const { contextBridge } = require('electron');

// Minimal, safe preload bridge with contextIsolation enabled.
// Does not expose Node.js APIs or interfere with Firebase, window.print(), or QZ Tray.
contextBridge.exposeInMainWorld('electronMeta', {
  isElectron: true,
  platform: process.platform,
});
