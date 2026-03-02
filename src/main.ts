/// <reference types="vite-plugin-electron/electron-env.d.ts" />

declare global {
  interface Window {
    electronAPI: {
      getDisplays: () => Promise<any[]>;
      toggleOutput: (displayId: number | null) => void;
      toggleNDI: (config: { enabled: boolean, name: string }) => Promise<boolean>;
      syncPlayback: (data: any) => void;
      onSyncPlayback: (callback: (event: any, data: any) => void) => void;
      onOutputClosed: (callback: () => void) => void;
      onRequestResync: (callback: () => void) => void;
      readFolder: (path: string) => Promise<{ path: string, name: string }[]>;
      getPathForFile: (file: File) => string;
      savePlaylist: (data: any) => Promise<boolean>;
      loadPlaylist: () => Promise<any>;
      readFileContent: (path: string) => Promise<any>;
      onRemoteControl: (callback: (command: string) => void) => void;
      getIp: () => Promise<string>;
    };
  }
}

// UI Elements
const displaySelect = document.getElementById('display-select') as HTMLSelectElement;
const playlistContainer = document.getElementById('playlist-container') as HTMLDivElement;
const clearPlaylistBtn = document.getElementById('clear-playlist') as HTMLButtonElement;
const deleteZone = document.getElementById('delete-zone') as HTMLDivElement;

let previewVideo = document.getElementById('preview-video') as HTMLVideoElement;
const previewImage1 = document.getElementById('preview-image-1') as HTMLImageElement;
const previewImage2 = document.getElementById('preview-image-2') as HTMLImageElement;
let previewAudio = document.getElementById('preview-audio') as HTMLAudioElement;
const noMediaMsg = document.getElementById('no-media-msg') as HTMLDivElement;

const btnPlayPause = document.getElementById('btn-play-pause') as HTMLButtonElement;
const timeCurrent = document.getElementById('time-current') as HTMLSpanElement;
const timeRemaining = document.getElementById('time-remaining') as HTMLSpanElement;
const timeTotal = document.getElementById('time-total') as HTMLSpanElement;
const seekBar = document.getElementById('seek-bar') as HTMLInputElement;
const seekBarTicks = document.getElementById('seek-bar-ticks') as HTMLDivElement;
const volumeBar = document.getElementById('volume-bar') as HTMLInputElement;
const volumeText = document.getElementById('volume-text') as HTMLSpanElement;
const nowPlayingTitle = document.getElementById('now-playing-title') as HTMLDivElement;
// const mediaModeSelect = document.getElementById('media-mode') as HTMLSelectElement;
// const volumeGainInput = document.getElementById('volume-gain') as HTMLInputElement;

const savePlaylistBtn = document.getElementById('save-playlist') as HTMLButtonElement;
const loadPlaylistBtn = document.getElementById('load-playlist-btn') as HTMLButtonElement;
const playlistFileInput = document.getElementById('playlist-file-input') as HTMLInputElement;

const sidebarResizer = document.getElementById('sidebar-resizer') as HTMLDivElement;
const playlistPane = document.querySelector('.playlist-pane') as HTMLElement;

// App Settings Elements
const appSettingsBtn = document.getElementById('app-settings-btn') as HTMLButtonElement;
const settingsModal = document.getElementById('settings-modal') as HTMLDivElement;
const closeSettingsBtn = document.getElementById('close-settings') as HTMLButtonElement;
const saveAppSettingsBtn = document.getElementById('save-app-settings') as HTMLButtonElement;
// const settingRemotePort = document.getElementById('setting-remote-port') as HTMLInputElement;
const settingNdiEnabled = document.getElementById('setting-ndi-enabled') as HTMLInputElement;
const settingNdiName = document.getElementById('setting-ndi-name') as HTMLInputElement;
const ndiStatusDot = document.getElementById('ndi-status-dot') as HTMLSpanElement;
const ndiStatusText = document.getElementById('ndi-status-text') as HTMLSpanElement;
const settingRemoteIp = document.getElementById('setting-remote-ip') as HTMLInputElement;
const shortcutButtons = document.querySelectorAll('.shortcut-key-btn') as NodeListOf<HTMLButtonElement>;
const tabButtons = document.querySelectorAll('.tab-btn');
const tabContents = document.querySelectorAll('.tab-content');

// State
interface PlaylistItem {
  id: string;
  name: string;
  path: string;
  type: 'video' | 'audio' | 'image' | 'slideshow';
  volume: number;
  fit: 'cover' | 'contain';
  subItems?: { path: string, name: string }[];
  start?: number;
  stop?: number;
  fadeTime?: number;
  fadeDuration?: number;
  thumbnail?: string;
  endMode?: 'stop' | 'loop' | 'continue';
}
let playlist: PlaylistItem[] = [];
let activeItemId: string | null = null;
let expandedItemId: string | null = null;
let currentMediaType: 'video' | 'audio' | 'image' | 'slideshow' | null = null;
let adHocSlideshowTimer: any = null;
let isPlaying = false;
let currentSlideshowIndex = 0;
let isCrossfadeToggle = false;
let isScrubbing = false;
let draggedItemIndex: number | null = null;
let recordingShortcutFor: string | null = null;
let shortcuts: Record<string, string> = {
  'play-pause': 'Space',
  'next': 'Control+ArrowRight',
  'prev': 'Control+ArrowLeft',
  'stop': 'Control+KeyS'
};

// Initialize
async function init() {
  // Sidebar resizing
  let isResizing = false;
  sidebarResizer.addEventListener('mousedown', () => {
    isResizing = true;
    document.body.style.cursor = 'col-resize';
  });

  document.addEventListener('mousemove', (e) => {
    if (!isResizing) return;
    const newWidth = e.clientX;
    if (newWidth > 370 && newWidth < 800) {
      playlistPane.style.width = `${newWidth}px`;
    }
  });

  document.addEventListener('mouseup', () => {
    isResizing = false;
    document.body.style.cursor = 'default';
  });

  // Fetch Host IP
  const ip = await window.electronAPI.getIp();
  if (settingRemoteIp) settingRemoteIp.value = ip;

  // Load shortcuts from storage
  const savedShortcuts = localStorage.getItem('app-shortcuts');
  if (savedShortcuts) {
    shortcuts = { ...shortcuts, ...JSON.parse(savedShortcuts) };
    shortcutButtons.forEach(btn => {
      const cmd = btn.dataset.command;
      if (cmd && shortcuts[cmd]) btn.textContent = shortcuts[cmd];
    });
  }

  // Shortcut Recording Logic
  shortcutButtons.forEach(btn => {
    btn.addEventListener('click', () => {
      if (recordingShortcutFor) {
        // Cancel previous recording
        const prevBtn = document.querySelector(`.shortcut-key-btn[data-command="${recordingShortcutFor}"]`);
        prevBtn?.classList.remove('recording');
      }
      recordingShortcutFor = btn.dataset.command || null;
      btn.classList.add('recording');
      btn.textContent = '...';
    });
  });

  window.addEventListener('keydown', (e) => {
    if (recordingShortcutFor) {
      e.preventDefault();
      const parts = [];
      if (e.ctrlKey) parts.push('Control');
      if (e.altKey) parts.push('Alt');
      if (e.shiftKey) parts.push('Shift');
      if (e.metaKey) parts.push('Meta');
      if (!['Control', 'Alt', 'Shift', 'Meta'].includes(e.key)) {
        parts.push(e.code === 'Space' ? 'Space' : e.code);
      }
      const shortcutStr = parts.join('+');

      const btn = document.querySelector(`.shortcut-key-btn[data-command="${recordingShortcutFor}"]`) as HTMLButtonElement;
      if (btn) {
        btn.textContent = shortcutStr;
        btn.classList.remove('recording');
        shortcuts[recordingShortcutFor] = shortcutStr;
        localStorage.setItem('app-shortcuts', JSON.stringify(shortcuts));
      }
      recordingShortcutFor = null;
      return;
    }

    // Global Shortcut execution (only if not focused on input)
    if (document.activeElement?.tagName === 'INPUT' || document.activeElement?.tagName === 'TEXTAREA') return;

    const parts = [];
    if (e.ctrlKey) parts.push('Control');
    if (e.altKey) parts.push('Alt');
    if (e.shiftKey) parts.push('Shift');
    if (e.metaKey) parts.push('Meta');
    if (!['Control', 'Alt', 'Shift', 'Meta'].includes(e.key)) {
      parts.push(e.code === 'Space' ? 'Space' : e.code);
    }
    const currentPress = parts.join('+');

    if (currentPress === shortcuts['play-pause']) { e.preventDefault(); togglePlaySelection(); }
    else if (currentPress === shortcuts['next']) { e.preventDefault(); skipNextClip(); }
    else if (currentPress === shortcuts['prev']) { e.preventDefault(); skipPrevClip(); }
    else if (currentPress === shortcuts['stop']) { e.preventDefault(); stopCurrentMedia(); }
  });

  const displays = await window.electronAPI.getDisplays();
  displays.forEach(d => {
    const opt = document.createElement('option');
    opt.value = d.id.toString();
    opt.textContent = `${d.label} (${d.bounds.width}x${d.bounds.height})`;
    displaySelect.appendChild(opt);
  });

  displaySelect.addEventListener('change', () => {
    const val = displaySelect.value;
    if (val) window.electronAPI.toggleOutput(parseInt(val));
    else window.electronAPI.toggleOutput(null);
  });

  // Delete Zone Drag Listeners
  deleteZone.addEventListener('dragover', (e) => {
    e.preventDefault();
    deleteZone.classList.add('active');
  });

  deleteZone.addEventListener('dragleave', () => {
    deleteZone.classList.remove('active');
  });

  deleteZone.addEventListener('drop', (e) => {
    e.preventDefault();
    deleteZone.classList.remove('active');
    deleteZone.classList.add('hidden');
    if (draggedItemIndex !== null) {
      const removedItem = playlist[draggedItemIndex];
      playlist.splice(draggedItemIndex, 1);
      if (activeItemId === removedItem.id) stopCurrentMedia();
      renderPlaylist();
      syncCurrentMedia();
      draggedItemIndex = null;
    }
  });

  window.electronAPI.onOutputClosed(() => { displaySelect.value = ""; });

  // FIX: Handle NDI Resync Request (Fixes Black Screen)
  window.electronAPI.onRequestResync(() => {
    console.log("NDI Window requested sync, pushing current state...");
    syncCurrentMedia();
  });

  // FIX: Handle NDI Status and Status logging with event underscore to prevent TS errors
  window.electronAPI.onSyncPlayback((_event, data) => {
    if (data.type === 'ndi-status') {
      console.log("NDI Status Update:", data.message);
      if (data.message === 'ready') {
        ndiStatusDot.className = 'dot online';
        ndiStatusText.textContent = 'Active: Streaming';
      } else {
        ndiStatusDot.className = 'dot offline';
        ndiStatusText.textContent = 'Inactive';
      }
    }
  });

  // App Settings Logic
  appSettingsBtn.addEventListener('click', () => settingsModal.classList.remove('hidden'));
  closeSettingsBtn.addEventListener('click', () => settingsModal.classList.add('hidden'));
  settingsModal.addEventListener('click', (e) => { if (e.target === settingsModal) settingsModal.classList.add('hidden'); });

  tabButtons.forEach(btn => {
    btn.addEventListener('click', () => {
      const tabId = (btn as HTMLElement).dataset.tab;
      tabButtons.forEach(b => b.classList.remove('active'));
      tabContents.forEach(c => c.classList.remove('active'));
      btn.classList.add('active');
      document.getElementById(`tab-${tabId}`)?.classList.add('active');
    });
  });

  // Modified Save Settings Listener (Functional NDI version)
  saveAppSettingsBtn.addEventListener('click', async () => {
    const enabled = settingNdiEnabled.checked;
    const name = settingNdiName.value;

    // This triggers the toggle-ndi handler in your electron/main.ts
    const success = await window.electronAPI.toggleNDI({ enabled, name });

    if (success && enabled) {
      ndiStatusDot.className = 'dot online';
      ndiStatusText.textContent = 'Active: Streaming';
    } else {
      ndiStatusDot.className = 'dot offline';
      ndiStatusText.textContent = 'Inactive';
    }

    settingsModal.classList.add('hidden');
  });

  initDragAndDrop();

  btnPlayPause.addEventListener('click', togglePlaySelection);
  seekBar.addEventListener('input', onSeek);
  volumeBar.addEventListener('input', onVolumeChange);
  // mediaModeSelect.addEventListener('change', onSettingsChangedGlobally);
  // volumeGainInput.addEventListener('input', onSettingsChangedGlobally);

  clearPlaylistBtn.addEventListener('click', () => {
    playlist = [];
    renderPlaylist();
    stopCurrentMedia();
  });

  savePlaylistBtn.addEventListener('click', savePlaylist);
  loadPlaylistBtn.addEventListener('click', () => {
    playlistFileInput.value = "";
    playlistFileInput.click();
  });
  playlistFileInput.addEventListener('change', async (e) => {
    const file = (e.target as HTMLInputElement).files?.[0];
    if (file) {
      const path = window.electronAPI.getPathForFile(file);
      await loadPlaylistFromFilePath(path);
    }
  });

  [previewVideo, previewAudio].forEach(media => {
    media.addEventListener('timeupdate', () => {
      if (activeItemId) {
        if (!isScrubbing) updateTimeDisplay(media);
        checkMediaBounds(media, activeItemId);
      }
    });
    media.addEventListener('loadedmetadata', () => {
      seekBar.max = media.duration.toString();
      timeTotal.textContent = formatTime(media.duration);
      updateTicks(media.duration);
    });
    media.addEventListener('ended', () => {
      const item = playlist.find(p => p.id === activeItemId);
      if (item) playNext(item.id);
    });
    media.addEventListener('error', () => {
      if (media.error) console.error('Media error:', media.error.code, media.error.message);
    });
  });

  window.addEventListener('resize', () => {
    if (currentMediaType === 'slideshow') {
      const item = playlist.find(p => p.id === activeItemId);
      if (item && item.subItems) updateTicks(0, item.subItems.length);
    } else {
      const media = currentMediaType === 'video' ? previewVideo : (currentMediaType === 'audio' ? previewAudio : null);
      if (media && media.duration) updateTicks(media.duration);
    }
  });

  window.electronAPI.onRemoteControl((cmd: string) => {
    if (cmd === 'play') { if (!isPlaying) togglePlaySelection(); }
    else if (cmd === 'pause') { if (isPlaying) togglePlaySelection(); }
    else if (cmd === 'stop') stopCurrentMedia();
    else if (cmd === 'next') skipNextClip();
    else if (cmd === 'prev') skipPrevClip();
    else if (cmd === 'endmode-stop') setCurrentItemEndMode('stop');
    else if (cmd === 'endmode-loop') setCurrentItemEndMode('loop');
    else if (cmd === 'endmode-continue') setCurrentItemEndMode('continue');
  });

  seekBar.addEventListener('input', onSeek);
  seekBar.addEventListener('change', onSeek);
}

function checkMediaBounds(media: HTMLMediaElement, itemId: string) {
  if (activeItemId === itemId) {
    const item = playlist.find(p => p.id === itemId);
    const stopPoint = item?.stop || media.duration;
    if (stopPoint > 0 && media.currentTime >= stopPoint) {
      playNext(itemId);
    }
  }
}

function initDragAndDrop() {
  document.addEventListener('dragover', (e) => {
    e.preventDefault();
    if (e.dataTransfer) {
      e.dataTransfer.dropEffect = draggedItemIndex !== null ? 'move' : 'copy';
    }
  });
  playlistContainer.addEventListener('drop', async (e) => {
    e.preventDefault();
    const files = e.dataTransfer?.files;
    if (files) await handleDropFiles(files);
  });
}

async function handleDropFiles(files: FileList, atIndex?: number) {
  let currentPos = (atIndex !== undefined) ? atIndex : playlist.length;
  for (let i = 0; i < files.length; i++) {
    const file = files[i];
    const path = window.electronAPI.getPathForFile(file);
    if (!path) continue;

    if (path.toLowerCase().endsWith('.json')) {
      await loadPlaylistFromFilePath(path);
      return;
    } else {
      const items = await window.electronAPI.readFolder(path);
      if (items.length > 1) {
        const imgs = items.filter(it => it.name.match(/\.(jpg|jpeg|png|webp|gif)$/i));
        if (imgs.length > 1) {
          addSlideshowToPlaylist(path, imgs, currentPos);
          currentPos++;
          continue;
        }
      }
      for (const item of items) {
        addGenericItemToPlaylist(item.path, item.name, currentPos);
        currentPos++;
      }
    }
  }
  renderPlaylist();
}

function addGenericItemToPlaylist(filePath: string, fileName: string, atIndex?: number) {
  let type: 'video' | 'audio' | 'image' | null = null;
  const name = fileName.toLowerCase();

  if (name.match(/\.(mp4|webm|mkv|avi|mov|m4v|m2ts|ts|3gp)$/i)) type = 'video';
  else if (name.match(/\.(mp3|wav|ogg|aac|m4a|flac)$/i)) type = 'audio';
  else if (name.match(/\.(jpg|jpeg|png|webp|gif)$/i)) type = 'image';

  if (!type) return;
  const item: PlaylistItem = {
    id: Math.random().toString(36).substring(7),
    name: fileName,
    path: filePath,
    type,
    volume: 1.0,
    fit: type === 'video' ? 'contain' : 'cover',
    start: (type === 'video' || type === 'audio') ? 0 : undefined,
    stop: (type === 'video' || type === 'audio') ? 0 : undefined
  };

  if (atIndex !== undefined) {
    playlist.splice(atIndex, 0, item);
  } else {
    playlist.push(item);
  }

  if (type === 'video') {
    generateThumbnail(filePath, (dataUrl) => {
      item.thumbnail = dataUrl;
      renderPlaylist();
    });
  } else if (type === 'audio') {
    generateWaveform(filePath, (dataUrl) => {
      item.thumbnail = dataUrl;
      renderPlaylist();
    });
  } else if (type === 'image') {
    item.thumbnail = `media://local/${filePath}`;
  }
}

function generateThumbnail(path: string, callback: (dataUrl: string) => void) {
  const video = document.createElement('video');
  video.src = `media://local/${path}`;
  video.crossOrigin = 'anonymous';
  video.muted = true;

  video.addEventListener('loadeddata', () => {
    const time = video.duration * 0.25;
    video.currentTime = time;
  });

  video.addEventListener('seeked', () => {
    const canvas = document.createElement('canvas');
    canvas.width = 160;
    canvas.height = 90;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      callback(canvas.toDataURL('image/jpeg', 0.7));
    }
    video.src = '';
    video.load();
  }, { once: true });
}

function generateWaveform(path: string, callback: (dataUrl: string) => void) {
  fetch(`media://local/${path}`)
    .then(response => response.arrayBuffer())
    .then(arrayBuffer => {
      const audioCtx = new AudioContext();
      return audioCtx.decodeAudioData(arrayBuffer);
    })
    .then(audioBuffer => {
      const canvas = document.createElement('canvas');
      canvas.width = 400;
      canvas.height = 80;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const rawData = audioBuffer.getChannelData(0);
      const samples = 100;
      const blockSize = Math.floor(rawData.length / samples);
      const filteredData = [];

      for (let i = 0; i < samples; i++) {
        let blockStart = blockSize * i;
        let sum = 0;
        for (let j = 0; j < blockSize; j++) {
          sum = sum + Math.abs(rawData[blockStart + j]);
        }
        filteredData.push(sum / blockSize);
      }

      const multiplier = Math.pow(Math.max(...filteredData), -1);
      const normalizedData = filteredData.map(n => n * multiplier);

      ctx.fillStyle = '#4fd1c5';
      const width = canvas.width / samples;

      normalizedData.forEach((val, i) => {
        const height = val * canvas.height;
        ctx.fillRect(i * width, (canvas.height - height) / 2, width - 1, height);
      });

      callback(canvas.toDataURL('image/png'));
    })
    .catch(err => console.error('Audio waveform error:', err));
}

function addSlideshowToPlaylist(folderPath: string, images: { path: string, name: string }[], atIndex?: number) {
  const folderName = folderPath.split(/[\\/]/).pop() || folderPath;
  const item: PlaylistItem = {
    id: Math.random().toString(36).substring(7),
    name: folderName,
    path: folderPath,
    type: 'slideshow',
    volume: 1.0,
    fit: 'contain',
    subItems: images,
    fadeTime: 5000,
    fadeDuration: 1000,
    endMode: 'continue'
  };

  if (atIndex !== undefined) {
    playlist.splice(atIndex, 0, item);
  } else {
    playlist.push(item);
  }
}

async function savePlaylist() { await window.electronAPI.savePlaylist(playlist); }

async function loadPlaylistFromFilePath(path: string) {
  try {
    const data = await window.electronAPI.readFileContent(path);
    if (data && Array.isArray(data)) {
      playlist = data;
      renderPlaylist();
      playlist.forEach(item => {
        if (item.type === 'video' && !item.thumbnail) {
          generateThumbnail(item.path, (dataUrl) => {
            item.thumbnail = dataUrl;
            renderPlaylist();
          });
        } else if (item.type === 'audio' && !item.thumbnail) {
          generateWaveform(item.path, (dataUrl) => {
            item.thumbnail = dataUrl;
            renderPlaylist();
          });
        } else if (item.type === 'image' && !item.thumbnail) {
          item.thumbnail = `media://local/${item.path}`;
          renderPlaylist();
        }
      });
    }
  } catch (e) { console.error(e); }
}

function renderPlaylist() {
  playlistContainer.innerHTML = '';
  if (playlist.length === 0) {
    playlistContainer.innerHTML = `<div class="drop-zone-hint">Drop Media Here<span>Video, Audio, Image, or Folders</span></div>`;
    return;
  }

  playlist.forEach((item, index) => {
    const div = document.createElement('div');
    const isActive = item.id === activeItemId;
    const isExpanded = item.id === expandedItemId;
    div.className = `playlist-item ${item.type === 'slideshow' ? 'slideshow' : ''} ${isActive ? 'active' : ''}`;
    div.draggable = true;

    const endModeIcons = { stop: '⏹️', loop: '🔁', continue: '⏭️' };
    const currentEndMode = item.endMode || 'stop';

    let contentHtml = '';
    if (item.type === 'slideshow') {
      contentHtml = `
						<div class="slideshow-header">
								<span class="slideshow-name">${index + 1}. ${item.name}</span>
								<div class="slideshow-actions">
									<button class="end-mode-toggle" title="End Mode: ${currentEndMode}">${endModeIcons[currentEndMode]}</button>
									<button class="expand-settings-btn ${isExpanded ? 'expanded' : ''}">⚙️</button>
									<div class="queue-status">${isActive ? '✅' : '🔳'}</div>
								</div>
						</div>
						<div class="item-controls-row">
								<div class="thumbnails-strip">${item.subItems?.map((s, i) => `<img src="media://local/${s.path}" class="thumb-preview ${isActive && currentSlideshowIndex === i ? 'active' : ''}" data-index="${i}" />`).join('')}</div>
						</div>
			 `;
    } else if (item.type === 'audio') {
      contentHtml = `
						<div class="audio-header">
								<span class="audio-name">${index + 1}. ${item.name}</span>
						</div>
						<div class="item-controls-row">
								<div class="audio-waveform-container">${item.thumbnail ? `<img src="${item.thumbnail}" style="width:100%;height:35px;object-fit:fill;"/>` : `<div style="color:#444;font-size:0.7rem;">Generating Waveform...</div>`}</div>
								<div class="audio-actions">
									<button class="end-mode-toggle" title="End Mode: ${currentEndMode}">${endModeIcons[currentEndMode]}</button>
									<button class="expand-settings-btn ${isExpanded ? 'expanded' : ''}">⚙️</button>
									<div class="queue-status">${isActive ? '✅' : '🔳'}</div>
								</div>
						</div>
			 `;
    } else {
      contentHtml = `
						<div class="item-controls-row">
								<div class="item-thumb">${item.thumbnail ? `<img src="${item.thumbnail}" style="width:100%;height:100%;object-fit:cover;border-radius:4px;"/>` : getIcon(item.type)}</div>
								<div class="item-details"><div class="item-title">${index + 1}. ${item.name}</div><div class="item-type">${item.type}</div></div>
								<div class="generic-actions">
									${item.type !== 'image' ? `<button class="end-mode-toggle" title="End Mode: ${currentEndMode}">${endModeIcons[currentEndMode]}</button>` : ''}
									<button class="expand-settings-btn ${isExpanded ? 'expanded' : ''}">⚙️</button>
									<div class="queue-status">${isActive ? '✅' : '🔳'}</div>
								</div>
						</div>
			 `;
    }

    div.innerHTML = `
				<div class="drag-handle">☰</div>
				<div class="item-main-area">
						${contentHtml}
				</div>
		`;

    const mainArea = div.querySelector('.item-main-area')!;
    if (isExpanded) mainArea.appendChild(renderSettingsPane(item));

    div.querySelector('.expand-settings-btn')?.addEventListener('click', (e) => {
      e.stopPropagation(); expandedItemId = isExpanded ? null : item.id; renderPlaylist();
    });

    div.querySelector('.end-mode-toggle')?.addEventListener('click', (e) => {
      e.stopPropagation();
      const modes: ('stop' | 'loop' | 'continue')[] = ['stop', 'loop', 'continue'];
      const currentIndex = modes.indexOf(item.endMode || 'stop');
      item.endMode = modes[(currentIndex + 1) % modes.length];
      renderPlaylist();
    });

    div.querySelectorAll('.thumb-preview').forEach(t => t.addEventListener('click', (e) => {
      e.stopPropagation(); if (activeItemId !== item.id) selectItem(item.id);
      jumpToSlideshowIndex(parseInt((t as HTMLElement).dataset.index || '0'));
    }));

    const strip = div.querySelector('.thumbnails-strip');
    if (strip) {
      strip.addEventListener('wheel', (e: any) => {
        if (e.deltaY !== 0) {
          e.preventDefault();
          strip.scrollLeft += e.deltaY;
        }
      }, { passive: false });
    }

    div.addEventListener('click', (e) => {
      const target = e.target as HTMLElement;
      if (!target.classList.contains('thumb-preview') && !target.closest('.item-settings')) {
        selectItem(item.id);
      }
    });

    div.addEventListener('dragstart', (e) => {
      draggedItemIndex = index;
      div.classList.add('dragging');
      deleteZone.classList.remove('hidden');
      if (e.dataTransfer) {
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', index.toString());
      }
    });

    div.addEventListener('dragover', (e) => {
      e.preventDefault();
      div.classList.add('drag-over');
    });

    div.addEventListener('dragleave', () => {
      div.classList.remove('drag-over');
    });

    div.addEventListener('drop', async (e) => {
      e.preventDefault();
      e.stopPropagation();
      div.classList.remove('drag-over');
      const files = e.dataTransfer?.files;
      if (files && files.length > 0) {
        await handleDropFiles(files, index);
        return;
      }
      if (draggedItemIndex !== null && draggedItemIndex !== index) {
        const movedItem = playlist.splice(draggedItemIndex, 1)[0];
        playlist.splice(index, 0, movedItem);
        renderPlaylist();
        syncCurrentMedia();
      }
    });

    div.addEventListener('dragend', () => {
      div.classList.remove('dragging');
      deleteZone.classList.add('hidden');
      draggedItemIndex = null;
    });
    playlistContainer.appendChild(div);
  });
}

function renderSettingsPane(item: PlaylistItem): HTMLElement {
  const pane = document.createElement('div');
  pane.className = 'item-settings';

  const isVideo = item.type === 'video';
  const isSlideshow = item.type === 'slideshow';
  const showGain = item.type !== 'image' && !isSlideshow;
  const dbValue = item.volume === 0 ? '-60.0' : (20 * Math.log10(item.volume)).toFixed(1);

  let duration = 0;
  if (isVideo || item.type === 'audio') {
    duration = (activeItemId === item.id) ? (isVideo ? previewVideo.duration : previewAudio.duration) : 0;
  }

  pane.innerHTML = `
				<div class="settings-main">
						${(isVideo || item.type === 'audio') ? `
								<div class="trim-timeline">
										<div class="settings-row" style="justify-content: space-between;">
												${!isSlideshow && item.type !== 'audio' ? `
												<select class="set-fit">
														<option value="contain" ${item.fit === 'contain' ? 'selected' : ''}>Contain</option>
														<option value="cover" ${item.fit === 'cover' ? 'selected' : ''}>Cover</option>
												</select>` : ''}
												<div class="gain-container" style="justify-content: flex-end;">
														<span style="font-size: 1.2rem;">🔊</span>
														<input type="number" class="set-gain" min="0" max="2" step="0.1" value="${item.volume}" style="width: 50px; background: transparent; border: 1px solid var(--border); color: inherit; border-radius: 4px; padding: 2px 4px; outline: none;"/>
														<div class="gain-db-readout" style="min-width: 55px; text-align: right;">${dbValue} dB</div>
												</div>
										</div>
										<div class="trim-track-container">
												<span class="trim-time start">${formatTime(item.start || 0)}</span>
												<div class="trim-visual">
														<div class="trim-selection"></div>
														<div class="trim-handle start" title="Drag Start"></div>
														<div class="trim-handle stop" title="Drag Stop"></div>
												</div>
												<span class="trim-time stop">${formatTime(item.stop || duration)}</span>
										</div>
										<div class="trim-inputs">
												<input type="number" step="0.1" class="set-start" value="${item.start || 0}" style="width: 60px; background: transparent; border: none; color: inherit; font-size: 0.8rem;"/>
												<div style="flex: 1; text-align: center; color: #666; font-size: 0.75rem;">${duration ? formatTime(duration) + ' Total' : 'Loading...'}</div>
												<input type="number" step="0.1" class="set-stop" value="${item.stop || 0}" style="width: 60px; background: transparent; border: none; color: inherit; font-size: 0.8rem; text-align: right;"/>
										</div>
								</div>
						` : `
								${isSlideshow ? `
										<div class="settings-row">
												<label>Fade Time</label>
												<input type="number" class="set-fade-time" value="${item.fadeTime}" />
												<span>ms</span>
										</div>
										<div class="settings-row">
												<label>Duration</label>
												<input type="number" class="set-fade-duration" value="${item.fadeDuration}" />
												<span>ms</span>
										</div>
								` : ''}
								<div class="settings-row">
										<label>Fit</label>
										<select class="set-fit">
												<option value="contain" ${item.fit === 'contain' ? 'selected' : ''}>Contain</option>
												<option value="cover" ${item.fit === 'cover' ? 'selected' : ''}>Cover</option>
										</select>
								</div>
								${showGain ? `
								<div class="settings-row">
										<label>Gain</label>
										<input type="number" class="set-gain" min="0" max="2" step="0.1" value="${item.volume}" style="width: 55px; background: transparent; border: 1px solid var(--border); color: inherit; border-radius: 4px; padding: 2px 4px; outline: none;"/>
										<div class="gain-db-readout" style="min-width: 55px; text-align: right;">${dbValue} dB</div>
								</div>` : ''}
						`}
				</div>
				<button class="save-settings-btn">
						<span style="font-size: 1.5rem;">💾</span>
						Save
				</button>
		`;

  const saveBtn = pane.querySelector('.save-settings-btn') as HTMLButtonElement;
  const gainRange = pane.querySelector('.set-gain') as HTMLInputElement;
  const dbReadout = pane.querySelector('.gain-db-readout') as HTMLDivElement;

  if (isVideo) {
    const trimVisual = pane.querySelector('.trim-visual') as HTMLDivElement;
    const selectionBar = pane.querySelector('.trim-selection') as HTMLDivElement;
    const handleStart = pane.querySelector('.trim-handle.start') as HTMLDivElement;
    const handleStop = pane.querySelector('.trim-handle.stop') as HTMLDivElement;
    const inputStart = pane.querySelector('.set-start') as HTMLInputElement;
    const inputStop = pane.querySelector('.set-stop') as HTMLInputElement;
    const displayStart = pane.querySelector('.trim-time.start') as HTMLSpanElement;
    const displayStop = pane.querySelector('.trim-time.stop') as HTMLSpanElement;

    const updateTrimVisual = () => {
      if (!duration) return;
      const s = parseFloat(inputStart.value) || 0;
      const e = parseFloat(inputStop.value) || duration;
      const sPct = (s / duration) * 100;
      const ePct = (e / duration) * 100;

      handleStart.style.left = `${sPct}%`;
      handleStop.style.left = `${ePct}%`;
      selectionBar.style.left = `${sPct}%`;
      selectionBar.style.width = `${Math.max(0, ePct - sPct)}%`;

      displayStart.textContent = formatTime(s);
      displayStop.textContent = formatTime(e);
    };

    let dragging: 'start' | 'stop' | null = null;
    const onMove = (evt: MouseEvent) => {
      if (!dragging || !duration) return;
      const rect = trimVisual.getBoundingClientRect();
      let pct = (evt.clientX - rect.left) / rect.width;
      pct = Math.max(0, Math.min(1, pct));
      const time = pct * duration;

      if (dragging === 'start') {
        const curE = parseFloat(inputStop.value) || duration;
        if (time < curE) inputStart.value = time.toFixed(1);
      } else {
        const curS = parseFloat(inputStart.value) || 0;
        if (time > curS) inputStop.value = time.toFixed(1);
      }
      saveBtn.classList.add('modified');
      updateTrimVisual();
    };

    handleStart?.addEventListener('mousedown', (e) => { e.stopPropagation(); dragging = 'start'; });
    handleStop?.addEventListener('mousedown', (e) => { e.stopPropagation(); dragging = 'stop'; });
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', () => { dragging = null; });

    if (!duration && activeItemId === item.id) {
      previewVideo.addEventListener('loadedmetadata', () => {
        duration = previewVideo.duration;
        updateTrimVisual();
      }, { once: true });
    } else {
      setTimeout(updateTrimVisual, 0);
    }

    [inputStart, inputStop].forEach(inp => inp.addEventListener('input', () => {
      saveBtn.classList.add('modified');
      updateTrimVisual();
    }));
  }

  const updateDB = () => {
    const val = parseFloat(gainRange.value);
    const db = val === 0 ? '-60.0' : (20 * Math.log10(val)).toFixed(1);
    if (dbReadout) dbReadout.textContent = `${db} dB`;
  };

  pane.querySelectorAll('input, select').forEach(i => i.addEventListener('input', () => {
    saveBtn.classList.add('modified');
    if (i === gainRange) updateDB();
  }));

  saveBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    if (isVideo || item.type === 'audio') {
      item.start = parseFloat((pane.querySelector('.set-start') as HTMLInputElement).value);
      item.stop = parseFloat((pane.querySelector('.set-stop') as HTMLInputElement).value);
    } else if (isSlideshow) {
      item.fadeTime = parseInt((pane.querySelector('.set-fade-time') as HTMLInputElement).value);
      item.fadeDuration = parseInt((pane.querySelector('.set-fade-duration') as HTMLInputElement).value);
    }
    const gainIn = pane.querySelector('.set-gain') as HTMLInputElement;
    if (gainIn) item.volume = parseFloat(gainIn.value);
    item.fit = (pane.querySelector('.set-fit') as HTMLSelectElement).value as any;
    saveBtn.classList.remove('modified');
    if (activeItemId === item.id) { applySettings(item); syncCurrentMedia(); }
  });
  return pane;
}

function applySettings(item: PlaylistItem) {
  const mode = item.fit;
  [previewVideo, previewImage1, previewImage2].forEach(el => el.style.objectFit = mode);
  if (item.type === 'video' || item.type === 'audio') {
    const media = item.type === 'video' ? previewVideo : previewAudio;
    media.volume = Math.min(1, parseFloat(volumeBar.value) * item.volume);
    if (item.start !== undefined && media.readyState >= 1) {
      if (media.currentTime < item.start) {
        media.currentTime = item.start;
      }
    }
  }
  if (item.type === 'slideshow' && isPlaying) {
    clearInterval(adHocSlideshowTimer);
    adHocSlideshowTimer = setInterval(playNext, item.fadeTime || 5000);
    const dur = (item.fadeDuration || 1000) / 1000;
    previewImage1.style.transitionDuration = `${dur}s`;
    previewImage2.style.transitionDuration = `${dur}s`;
  }
}

function getIcon(type: string): string {
  if (type === 'video') return '🎬';
  if (type === 'audio') return '🎵';
  if (type === 'image') return '🖼️';
  return '📄';
}

function selectItem(id: string, autoPlay: boolean = false) {
  const item = playlist.find(p => p.id === id);
  if (!item) return;
  activeItemId = id;
  expandedItemId = null;
  currentMediaType = item.type;
  renderPlaylist(); nowPlayingTitle.textContent = item.name;
  // if (mediaModeSelect) mediaModeSelect.value = item.fit;
  // if (volumeGainInput) volumeGainInput.value = item.volume.toString();

  [previewVideo, previewImage1, previewImage2, previewAudio].forEach(el => el.classList.add('hidden'));
  noMediaMsg.classList.add('hidden'); previewVideo.pause(); previewAudio.pause();
  isPlaying = autoPlay;
  btnPlayPause.textContent = isPlaying ? '⏸' : '▶';
  clearInterval(adHocSlideshowTimer);
  currentSlideshowIndex = 0;
  syncCurrentMedia();

  if (item.type === 'video' || item.type === 'audio') {
    const media = item.type === 'video' ? previewVideo : previewAudio;
    const newMedia = media.cloneNode(true) as HTMLMediaElement;
    media.parentNode?.replaceChild(newMedia, media);

    if (item.type === 'video') previewVideo = newMedia as HTMLVideoElement;
    else previewAudio = newMedia as HTMLAudioElement;

    const performStartJump = () => {
      const startVal = item.start || 0;
      newMedia.currentTime = startVal;
      let attempts = 0;
      const checkInt = setInterval(() => {
        attempts++;
        if (Math.abs(newMedia.currentTime - startVal) < 0.3) {
          clearInterval(checkInt);
          if (autoPlay) { newMedia.play().catch(() => { }); }
          else { newMedia.pause(); }
          syncCurrentMedia();
        } else {
          newMedia.currentTime = startVal;
        }
        if (attempts > 15) clearInterval(checkInt);
      }, 100);
    };

    newMedia.addEventListener('canplay', () => { performStartJump(); }, { once: true });
    newMedia.addEventListener('error', () => { if (newMedia.error) console.error('Media load error:', newMedia.error.code, newMedia.error.message); });
    newMedia.addEventListener('timeupdate', () => { if (!isScrubbing) updateTimeDisplay(newMedia); checkMediaBounds(newMedia, item.id); });
    newMedia.addEventListener('loadedmetadata', () => {
      seekBar.max = newMedia.duration.toString();
      timeTotal.textContent = formatTime(newMedia.duration);
      updateTicks(newMedia.duration);
      syncCurrentMedia();
    });
    newMedia.addEventListener('ended', () => playNext(item.id));
    newMedia.src = `media://local/${item.path}`;
    newMedia.classList.remove('hidden');

  } else if (item.type === 'image') {
    previewImage1.src = `media://local/${item.path}`; previewImage1.classList.remove('hidden'); previewImage1.style.opacity = '1';
    timeCurrent.textContent = '00:00'; timeRemaining.textContent = '00:00'; timeTotal.textContent = '00:00'; seekBar.value = '0';
  } else if (item.type === 'slideshow' && item.subItems?.length) {
    const total = item.subItems.length;
    previewImage1.src = `media://local/${item.subItems[0].path}`; previewImage1.classList.remove('hidden'); previewImage1.style.opacity = '1';
    timeCurrent.textContent = `1 / ${total}`;
    timeRemaining.textContent = `${total - 1} left`;
    timeTotal.textContent = total.toString();
    seekBar.max = (total - 1).toString();
    seekBar.value = '0';
    updateTicks(0, total);
  }
  setTimeout(() => applySettings(item), 200);
  if (item.type !== 'video' && item.type !== 'audio') syncCurrentMedia();
}

function jumpToSlideshowIndex(idx: number) {
  const item = playlist.find(p => p.id === activeItemId);
  if (!item || item.type !== 'slideshow' || !item.subItems) return;
  currentSlideshowIndex = idx;
  const path = item.subItems[currentSlideshowIndex].path;
  const nextImg = isCrossfadeToggle ? previewImage1 : previewImage2;
  const currImg = isCrossfadeToggle ? previewImage2 : previewImage1;
  nextImg.src = `media://local/${path}`; nextImg.classList.remove('hidden');
  setTimeout(() => { nextImg.style.opacity = '1'; currImg.style.opacity = '0'; isCrossfadeToggle = !isCrossfadeToggle; }, 50);

  // Update UI slide counter and playhead
  timeCurrent.textContent = `${idx + 1} / ${item.subItems.length}`;
  timeRemaining.textContent = `${item.subItems.length - idx - 1} left`;
  seekBar.value = idx.toString();

  renderPlaylist(); syncCurrentMedia();
}

function stopCurrentMedia() {
  activeItemId = null; currentMediaType = null;
  [previewVideo, previewAudio].forEach(m => m.pause());
  [previewVideo, previewAudio, previewImage1, previewImage2].forEach(el => { (el as any).src = ""; el.classList.add('hidden'); });
  noMediaMsg.classList.remove('hidden'); nowPlayingTitle.textContent = 'N/A';
  btnPlayPause.textContent = '▶'; timeCurrent.textContent = '00:00'; timeTotal.textContent = '00:00'; seekBar.value = '0';
  clearInterval(adHocSlideshowTimer); isPlaying = false;
  window.electronAPI.syncPlayback({ type: 'load', mediaType: null });
}

function playNext(fromId?: string) {
  if (!activeItemId) return;
  if (fromId && fromId !== activeItemId) return;

  const idx = playlist.findIndex(p => p.id === activeItemId);
  if (idx === -1) return;
  const item = playlist[idx];
  const mode = item.endMode || 'stop';

  if (item.type === 'slideshow' && item.subItems && currentSlideshowIndex < item.subItems.length - 1) {
    jumpToSlideshowIndex(currentSlideshowIndex + 1);
    return;
  }

  if (mode === 'loop') {
    if (item.type === 'video' || item.type === 'audio') {
      const media = item.type === 'video' ? previewVideo : previewAudio;
      media.currentTime = item.start || 0;
      media.play().catch(() => { });
    } else if (item.type === 'slideshow') {
      jumpToSlideshowIndex(0);
    }
    return;
  }

  if (mode === 'continue' && idx < playlist.length - 1) {
    const nextItem = playlist[idx + 1];
    selectItem(nextItem.id, true);
    if (nextItem.type === 'slideshow' || nextItem.type === 'image') {
      adHocSlideshowTimer = setInterval(() => playNext(nextItem.id), nextItem.fadeTime || 5000);
      syncCurrentMedia();
    }
    return;
  }
  stopCurrentMedia();
}

function skipNextClip() {
  let targetIdx = 0;
  if (activeItemId) {
    const idx = playlist.findIndex(p => p.id === activeItemId);
    targetIdx = idx + 1;
  }
  if (targetIdx < playlist.length) {
    selectItem(playlist[targetIdx].id, false);
  }
}

function skipPrevClip() {
  let targetIdx = 0;
  if (activeItemId) {
    const idx = playlist.findIndex(p => p.id === activeItemId);
    targetIdx = idx - 1;
  }
  if (targetIdx >= 0 && targetIdx < playlist.length) {
    selectItem(playlist[targetIdx].id, false);
  }
}

// function playPrev removed in favor of skipPrevClip

function togglePlaySelection() {
  if (!currentMediaType) return;
  isPlaying = !isPlaying; btnPlayPause.textContent = isPlaying ? '⏸' : '▶';
  const media = currentMediaType === 'video' ? previewVideo : (currentMediaType === 'audio' ? previewAudio : null);
  if (media) {
    if (isPlaying) {
      const item = playlist.find(p => p.id === activeItemId);
      if (item && item.start !== undefined && media.readyState >= 1) {
        if (media.currentTime < item.start) media.currentTime = item.start;
      }
      media.play().catch(() => { });
    }
    else media.pause();
  } else if (currentMediaType === 'image' || currentMediaType === 'slideshow') {
    if (isPlaying) {
      const i = playlist.find(p => p.id === activeItemId);
      adHocSlideshowTimer = setInterval(playNext, i?.fadeTime || 5000);
    } else clearInterval(adHocSlideshowTimer);
  }
  window.electronAPI.syncPlayback({ type: isPlaying ? 'play' : 'pause', mediaType: currentMediaType });
}

function onSeek(e: Event) {
  isScrubbing = e.type === 'input';
  const time = parseFloat(seekBar.value);
  const media = currentMediaType === 'video' ? previewVideo : (currentMediaType === 'audio' ? previewAudio : null);
  if (media) {
    media.currentTime = time;
  } else if (currentMediaType === 'slideshow') {
    const item = playlist.find(p => p.id === activeItemId);
    const idx = Math.floor(time);
    if (item && item.type === 'slideshow' && idx !== currentSlideshowIndex) {
      jumpToSlideshowIndex(idx);
    }
  }
  window.electronAPI.syncPlayback({ type: 'seek', time, mediaType: currentMediaType });
}

function onVolumeChange() {
  const item = playlist.find(p => p.id === activeItemId);
  const gain = item ? item.volume : 1.0;
  previewVideo.volume = Math.min(1, parseFloat(volumeBar.value) * gain);
  previewAudio.volume = Math.min(1, parseFloat(volumeBar.value) * gain);
  const vol = parseFloat(volumeBar.value);
  const db = vol === 0 ? -60 : Math.round(20 * Math.log10(vol));
  volumeText.textContent = `${db > 0 ? '+' : ''}${db} dB`;
  window.electronAPI.syncPlayback({ type: 'volume', volume: vol, volumeGain: gain });
}

function setCurrentItemEndMode(mode: 'stop' | 'loop' | 'continue') {
  if (!activeItemId) return;
  const item = playlist.find(p => p.id === activeItemId);
  if (item) {
    item.endMode = mode;
    renderPlaylist(); // Update UI icons in playlist
    syncCurrentMedia(); // Sync metadata to Companion
  }
}

/*
function onSettingsChangedGlobally() {
  if (!activeItemId) return;
  const item = playlist.find(p => p.id === activeItemId);
  if (item) {
    item.fit = mediaModeSelect.value as any;
    item.volume = parseFloat(volumeGainInput.value);
    applySettings(item);
    syncCurrentMedia();
    renderPlaylist();
  }
}
*/

function syncCurrentMedia() {
  if (!activeItemId) return;
  const idx = playlist.findIndex(p => p.id === activeItemId);
  if (idx === -1) return;
  const item = playlist[idx];
  const nextItem = playlist[idx + 1];

  const m = item.type === 'video' ? previewVideo : (item.type === 'audio' ? previewAudio : null);
  window.electronAPI.syncPlayback({
    type: 'load',
    mediaType: item.type,
    path: item.type === 'slideshow' && item.subItems ? item.subItems[currentSlideshowIndex].path : item.path,
    currentName: item.name,
    nextName: nextItem ? nextItem.name : 'None',
    playing: isPlaying,
    currentTime: m ? m.currentTime : null,
    duration: m ? m.duration : null,
    volumeGain: item.volume,
    fitMode: item.fit,
    volume: parseFloat(volumeBar.value),
    slideshowIndex: currentSlideshowIndex,
    totalSlides: item.type === 'slideshow' && item.subItems ? item.subItems.length : 0,
    fadeDuration: item.fadeDuration,
    endMode: item.endMode || 'stop'
  });
}

function formatTime(secs: number) {
  if (isNaN(secs)) return '00:00';
  const m = Math.floor(secs / 60); const s = Math.floor(secs % 60);
  return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
}

function updateTimeDisplay(media: HTMLMediaElement) {
  timeCurrent.textContent = formatTime(media.currentTime);
  const remaining = (media.duration || 0) - media.currentTime;
  if (timeRemaining) timeRemaining.textContent = formatTime(remaining > 0 ? remaining : 0);
  seekBar.value = media.currentTime.toString();

  window.electronAPI.syncPlayback({
    currentTime: media.currentTime,
    duration: media.duration || 0,
    playing: !media.paused
  });
}

function updateTicks(duration: number, totalSlides?: number) {
  if (totalSlides && totalSlides > 0) {
    const tickPct = (1 / totalSlides) * 100;
    // Distributed ticks for slideshow - adding a subtle vertical line at each slide boundary
    seekBarTicks.style.backgroundImage = `repeating-linear-gradient(90deg, rgba(255,255,255,0.4), rgba(255,255,255,0.4) 1px, transparent 1px, transparent ${tickPct}%)`;
    return;
  }
  if (!duration || duration <= 0) {
    seekBarTicks.style.backgroundImage = 'none';
    return;
  }
  const totalWidth = seekBarTicks.offsetWidth;
  if (totalWidth <= 0) {
    const tickPct = (1 / duration) * 100;
    seekBarTicks.style.backgroundImage = `repeating-linear-gradient(90deg, rgba(255,255,255,0.2), rgba(255,255,255,0.2) 1px, transparent 1px, transparent ${tickPct}%)`;
  } else {
    const pxPerSec = totalWidth / duration;
    seekBarTicks.style.backgroundImage = `repeating-linear-gradient(90deg, rgba(255,255,255,0.2), rgba(255,255,255,0.2) 1px, transparent 1px, transparent ${pxPerSec}px)`;
  }
}

init();