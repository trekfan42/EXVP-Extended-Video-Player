import { ipcRenderer, contextBridge, webUtils } from 'electron';

contextBridge.exposeInMainWorld('electronAPI', {
    getDisplays: () => ipcRenderer.invoke('get-displays'),
    syncPlayback: (data: any) => ipcRenderer.send('sync-playback', data),
    toggleOutput: (displayId: number | null) => ipcRenderer.send('toggle-output', displayId),
    toggleNDI: (config: { enabled: boolean; name: string }) => ipcRenderer.invoke("toggle-ndi", config), onSyncPlayback: (callback: (event: any, data: any) => void) => ipcRenderer.on('sync-playback', callback),
    onOutputClosed: (callback: () => void) => ipcRenderer.on('output-closed', callback),
    onRequestResync: (callback: () => void) => ipcRenderer.on('request-resync', callback),
    readFolder: (path: string) => ipcRenderer.invoke('read-folder', path),
    getPathForFile: (file: File) => webUtils.getPathForFile(file),
    savePlaylist: (data: any) => ipcRenderer.invoke('save-playlist', data),
    loadPlaylist: () => ipcRenderer.invoke('load-playlist'),
    readFileContent: (path: string) => ipcRenderer.invoke('read-file-content', path),
    onRemoteControl: (callback: (command: string) => void) => ipcRenderer.on('remote-control', (event, cmd) => callback(cmd)),
    getIp: () => ipcRenderer.invoke('get-ip'),
});
