// The YouTube player window's page may do one thing: tell the app what the player says (youtube-player.js).
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('ytReport', (msg) => ipcRenderer.send('youtube:report', msg));
