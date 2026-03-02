import { app, BrowserWindow, ipcMain, screen, protocol, net, dialog } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import http from 'node:http';
import os from 'node:os';
import { Readable } from 'node:stream';
import { WebSocketServer, WebSocket } from 'ws';
import grandiose from 'grandiose';

const API_PORT = 12345;
let wsServer: WebSocketServer;
let clients: Set<WebSocket> = new Set();

// Enable hardware accelerated video decoding and H.265 (HEVC) where available
app.commandLine.appendSwitch('platform-hevc-decoder-support');
app.commandLine.appendSwitch('enable-clear-hevc-for-testing');
app.commandLine.appendSwitch('enable-features', 'PlatformHEVCDecoderSupport');
app.commandLine.appendSwitch('enable-gpu-rasterization');
app.commandLine.appendSwitch('enable-zero-copy');
app.commandLine.appendSwitch('ignore-gpu-blocklist');

// Cache names to avoid "None" on subsequent syncs
let lastKnownStatus = {
    elapsed: '00:00',
    remaining: '00:00',
    current: 'None',
    next: 'None',
    playing: false,
    playMode: 'stop'
};

// Near your other global variables
let ndiSender: any = null;

// Add this handler inside app.whenReady()
ipcMain.handle('toggle-ndi', async (_event, { enabled, name }) => {
    try {
        if (enabled && !ndiSender) {
            ndiSender = await grandiose.send({
                name: name || "Electron-NDI-Output",
                groups: "Andrew-Production" // Your production group
            });
            console.log("🚀 NDI Sender active");
            return true;
        } else if (!enabled && ndiSender) {
            // There is no explicit .close() in grandiose; 
            // we null it to stop the feed
            ndiSender = null;
            return false;
        }
    } catch (e) {
        console.error("NDI Toggle Error:", e);
        return false;
    }
});

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const APP_ROOT = path.join(__dirname, '..');
process.env.APP_ROOT = APP_ROOT;

export const VITE_DEV_SERVER_URL = process.env['VITE_DEV_SERVER_URL'];
export const MAIN_DIST = path.join(APP_ROOT, 'dist-electron');
export const RENDERER_DIST = path.join(APP_ROOT, 'dist');

const VITE_PUBLIC = VITE_DEV_SERVER_URL ? path.join(APP_ROOT, 'public') : RENDERER_DIST;
process.env.VITE_PUBLIC = VITE_PUBLIC;

protocol.registerSchemesAsPrivileged([
    { scheme: 'media', privileges: { bypassCSP: true, stream: true, standard: true, secure: true, supportFetchAPI: true } }
]);

let mainWindow: BrowserWindow | null;
let outputWindow: BrowserWindow | null = null;

function createWindow() {
    mainWindow = new BrowserWindow({
        icon: path.join(VITE_PUBLIC, 'electron-vite.svg'),
        webPreferences: {
            preload: path.join(__dirname, 'preload.mjs'),
            webSecurity: true,
        },
        width: 1200,
        height: 800,
        autoHideMenuBar: true,
    });

    if (VITE_DEV_SERVER_URL) {
        mainWindow.loadURL(VITE_DEV_SERVER_URL);
        // mainWindow.webContents.openDevTools();
    } else {
        mainWindow.loadFile(path.join(RENDERER_DIST, 'index.html'));
    }

    mainWindow.on('close', () => {
        closeOutputWindow();
    });
}

app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
        app.quit();
        mainWindow = null;
    }
});

function closeOutputWindow() {
    if (outputWindow) {
        outputWindow.close();
        outputWindow = null;
    }
}

app.whenReady().then(() => {
    protocol.handle('media', async (request) => {
        try {
            const url = new URL(request.url);
            let filePath = decodeURIComponent(url.pathname);

            if (process.platform === 'win32') {
                if (filePath.startsWith('/')) filePath = filePath.slice(1);
                if (filePath.startsWith('local/')) filePath = filePath.slice(6);
            }

            const normalizedPath = path.normalize(filePath);
            if (!fs.existsSync(normalizedPath)) {
                return new Response('File not found', { status: 404 });
            }

            const stats = fs.statSync(normalizedPath);
            const fileSize = stats.size;
            const range = request.headers.get('Range');
            const ext = path.extname(normalizedPath).toLowerCase();

            // expanded MIME map for pro-production formats
            const mimeMap: Record<string, string> = {
                '.mp4': 'video/mp4',
                '.m4v': 'video/mp4',
                '.mov': 'video/mp4',
                '.webm': 'video/webm',
                '.mkv': 'video/x-matroska',
                '.mp3': 'audio/mpeg',
                '.m4a': 'audio/mp4',
                '.wav': 'audio/wav',
                '.flac': 'audio/flac',
                '.ogg': 'audio/ogg',
                '.jpg': 'image/jpeg',
                '.jpeg': 'image/jpeg',
                '.png': 'image/png',
                '.gif': 'image/gif',
                '.webp': 'image/webp'
            };
            const contentType = mimeMap[ext] || 'application/octet-stream';

            if (range) {
                const parts = range.replace(/bytes=/, "").split("-");
                const start = parseInt(parts[0], 10);
                const end = parts[1] ? parseInt(parts[1], 10) : fileSize - 1;
                const chunksize = (end - start) + 1;

                const stream = fs.createReadStream(normalizedPath, { start, end });
                const webStream = Readable.toWeb(stream);

                return new Response(webStream as any, {
                    status: 206,
                    headers: {
                        'Content-Range': `bytes ${start}-${end}/${fileSize}`,
                        'Accept-Ranges': 'bytes',
                        'Content-Length': chunksize.toString(),
                        'Content-Type': contentType,
                    }
                });
            } else {
                const stream = fs.createReadStream(normalizedPath);
                const webStream = Readable.toWeb(stream);
                return new Response(webStream as any, {
                    headers: {
                        'Content-Length': fileSize.toString(),
                        'Content-Type': contentType,
                        'Accept-Ranges': 'bytes',
                    }
                });
            }
        } catch (e) {
            console.error('Protocol handler error:', e);
            return new Response('Error loading media', { status: 500 });
        }
    });

    ipcMain.handle('find-ndi-sources', async () => {
        try {
            console.log('Finding NDI sources...');
            const sources = await grandiose.find();
            return sources;
        } catch (e) {
            console.error('Error finding NDI sources:', e);
            return [];
        }
    });

    ipcMain.handle('get-ip', () => {
        const nets = os.networkInterfaces();
        for (const name of Object.keys(nets)) {
            for (const net of nets[name]!) {
                if (net.family === 'IPv4' && !net.internal) {
                    return net.address;
                }
            }
        }
        return '127.0.0.1';
    });

    createWindow();

    // IPC handlers
    ipcMain.handle('get-displays', () => {
        const displays = screen.getAllDisplays();
        return displays.map(d => ({
            id: d.id,
            bounds: d.bounds,
            label: d.label || `Display ${d.id}`,
        }));
    });

    ipcMain.handle('read-folder', async (event, folderPath) => {
        const results: { path: string, name: string }[] = [];

        const readRecursive = (dir: string) => {
            const files = fs.readdirSync(dir);
            for (const file of files) {
                const fullPath = path.join(dir, file);
                const stat = fs.statSync(fullPath);
                if (stat.isDirectory()) {
                    readRecursive(fullPath);
                } else {
                    results.push({ path: fullPath, name: file });
                }
            }
        };

        try {
            if (fs.statSync(folderPath).isDirectory()) {
                readRecursive(folderPath);
            } else {
                results.push({ path: folderPath, name: path.basename(folderPath) });
            }
        } catch (e) {
            console.error('Error reading folder:', e);
        }
        return results;
    });

    ipcMain.on('toggle-output', (event, displayId) => {
        if (outputWindow) {
            outputWindow.close();
            outputWindow = null;
            if (!displayId) return; // just closing
        }

        if (!displayId) return;

        const displays = screen.getAllDisplays();
        const targetDisplay = displays.find(d => d.id === displayId);

        if (targetDisplay) {
            outputWindow = new BrowserWindow({
                x: targetDisplay.bounds.x,
                y: targetDisplay.bounds.y,
                width: targetDisplay.bounds.width,
                height: targetDisplay.bounds.height,
                fullscreen: true,
                frame: false,
                alwaysOnTop: true,
                webPreferences: {
                    preload: path.join(__dirname, 'preload.mjs'),
                    webSecurity: true,
                },
            });

            if (VITE_DEV_SERVER_URL) {
                outputWindow.loadURL(`${VITE_DEV_SERVER_URL}output.html`);
                // outputWindow.webContents.openDevTools();
            } else {
                outputWindow.loadFile(path.join(RENDERER_DIST, 'output.html'));
            }

            outputWindow.on('closed', () => {
                outputWindow = null;
                if (mainWindow) {
                    mainWindow.webContents.send('output-closed');
                }
            });

            // Request resync when output is ready
            outputWindow.webContents.on('did-finish-load', () => {
                if (mainWindow) {
                    mainWindow.webContents.send('request-resync');
                }
            });
        }
    });

    // Relay playback commands
    ipcMain.on('sync-playback', (event, data) => {
        if (outputWindow) {
            outputWindow.webContents.send('sync-playback', data);
        }

        // Merge updates into cache
        if (data.currentName !== undefined) lastKnownStatus.current = data.currentName || 'None';
        if (data.nextName !== undefined) lastKnownStatus.next = data.nextName || 'None';
        if (data.playing !== undefined) lastKnownStatus.playing = !!data.playing;
        if (data.endMode !== undefined) lastKnownStatus.playMode = data.endMode;

        if (data.mediaType === 'slideshow' && data.totalSlides > 0) {
            const currentIdx = data.slideshowIndex ?? 0;
            const total = data.totalSlides;
            lastKnownStatus.elapsed = `${currentIdx + 1}/${total}`;
            lastKnownStatus.remaining = `${total - currentIdx - 1}/${total}`;
        } else if (data.currentTime !== undefined) {
            lastKnownStatus.elapsed = formatTime(data.currentTime);
            if (data.duration !== undefined && data.duration > 0) {
                lastKnownStatus.remaining = formatTime(Math.max(0, data.duration - data.currentTime));
            } else {
                lastKnownStatus.remaining = '00:00';
            }
        }

        // Broadcast current state
        const msg = JSON.stringify(lastKnownStatus);
        clients.forEach(c => {
            if (c.readyState === WebSocket.OPEN) c.send(msg);
        });
    });

    // HTTP + WebSocket Server for Remote Control
    const server = http.createServer((req, res) => {
        const url = req.url || '';
        let cmd = '';
        if (url === '/api/play') cmd = 'play';
        else if (url === '/api/pause') cmd = 'pause';
        else if (url === '/api/stop') cmd = 'stop';
        else if (url === '/api/next') cmd = 'next';
        else if (url === '/api/prev') cmd = 'prev';
        else if (url === '/api/mode/stop') cmd = 'endmode-stop';
        else if (url === '/api/mode/loop') cmd = 'endmode-loop';
        else if (url === '/api/mode/continue') cmd = 'endmode-continue';

        if (cmd && mainWindow) {
            mainWindow.webContents.send('remote-control', cmd);
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ status: 'ok', command: cmd }));
        } else {
            res.writeHead(404);
            res.end();
        }
    });

    wsServer = new WebSocketServer({ server });
    wsServer.on('connection', (ws) => {
        clients.add(ws);
        ws.on('close', () => clients.delete(ws));
    });

    server.listen(API_PORT, () => {
        console.log(`Remote Control Server listening on port ${API_PORT}`);
    });

    function formatTime(secs: number) {
        if (isNaN(secs)) return '00:00';
        const m = Math.floor(secs / 60); const s = Math.floor(secs % 60);
        return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
    }

    ipcMain.handle('save-playlist', async (event, playlistData) => {
        const { filePath } = await dialog.showSaveDialog(mainWindow!, {
            title: 'Save Playlist',
            filters: [{ name: 'JSON', extensions: ['json'] }]
        });
        if (filePath) {
            fs.writeFileSync(filePath, JSON.stringify(playlistData, null, 2));
            return true;
        }
        return false;
    });

    ipcMain.handle('load-playlist', async () => {
        const { filePaths } = await dialog.showOpenDialog(mainWindow!, {
            title: 'Load Playlist',
            filters: [{ name: 'JSON', extensions: ['json'] }],
            properties: ['openFile']
        });
        if (filePaths && filePaths.length > 0) {
            const content = fs.readFileSync(filePaths[0], 'utf-8');
            return JSON.parse(content);
        }
        return null;
    });

    ipcMain.handle('read-file-content', async (event, filePath) => {
        try {
            const content = fs.readFileSync(filePath, 'utf-8');
            return JSON.parse(content);
        } catch (e) {
            return null;
        }
    });
});
