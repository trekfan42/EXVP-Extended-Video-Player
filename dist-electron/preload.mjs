"use strict";
const electron = require("electron");
electron.contextBridge.exposeInMainWorld("electronAPI", {
  getDisplays: () => electron.ipcRenderer.invoke("get-displays"),
  syncPlayback: (data) => electron.ipcRenderer.send("sync-playback", data),
  toggleOutput: (displayId) => electron.ipcRenderer.send("toggle-output", displayId),
  toggleNDI: (config) => electron.ipcRenderer.invoke("toggle-ndi", config),
  onSyncPlayback: (callback) => electron.ipcRenderer.on("sync-playback", callback),
  onOutputClosed: (callback) => electron.ipcRenderer.on("output-closed", callback),
  onRequestResync: (callback) => electron.ipcRenderer.on("request-resync", callback),
  readFolder: (path) => electron.ipcRenderer.invoke("read-folder", path),
  getPathForFile: (file) => electron.webUtils.getPathForFile(file),
  savePlaylist: (data) => electron.ipcRenderer.invoke("save-playlist", data),
  loadPlaylist: () => electron.ipcRenderer.invoke("load-playlist"),
  readFileContent: (path) => electron.ipcRenderer.invoke("read-file-content", path),
  onRemoteControl: (callback) => electron.ipcRenderer.on("remote-control", (event, cmd) => callback(cmd)),
  getIp: () => electron.ipcRenderer.invoke("get-ip")
});
