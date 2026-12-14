// MinaStat — preload. Exposes a tiny, safe bridge so the in-app toolbar buttons
// can trigger the same native save/open handlers as the File menu.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('desktop', {
  saveProject: () => ipcRenderer.invoke('project:save'),
  saveProjectAs: () => ipcRenderer.invoke('project:saveAs'),
  openProject: () => ipcRenderer.invoke('project:open'),
  getSession: () => ipcRenderer.invoke('session:get'),
  checkpointSession: (json, token) => ipcRenderer.invoke('session:checkpoint', json, token),
  restoreSession: (id) => ipcRenderer.invoke('session:restore', id),
  startFresh: () => ipcRenderer.invoke('session:fresh'),
  replaceProject: (json, options) => ipcRenderer.invoke('project:replace', json, options),
  // listener({ unsaved }) after every checkpoint, open, save, new, restore and replace (the Save icon).
  // Returns a function that stops listening.
  onSaveState: (listener) => {
    const heard = (_event, state) => listener({ unsaved: !!(state && state.unsaved) });
    ipcRenderer.on('project:saveState', heard);
    return () => { ipcRenderer.removeListener('project:saveState', heard); };
  },
});
