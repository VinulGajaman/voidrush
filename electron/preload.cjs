const { contextBridge, ipcRenderer } = require('electron');

// The page can do one thing outside of itself: close the game. The rest answers only in an automated check.
contextBridge.exposeInMainWorld('shell', {
  quit: () => ipcRenderer.send('quit'),
  report: (result) => ipcRenderer.send('report', result),
  shot: (name) => ipcRenderer.invoke('shot', name),
  keep: (name, bytes) => ipcRenderer.invoke('keep', name, bytes),
});
