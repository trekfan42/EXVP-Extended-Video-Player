/// <reference types="vite-plugin-electron/electron-env.d.ts" />

const video = document.getElementById('output-video') as HTMLVideoElement;
const image1 = document.getElementById('output-image-1') as HTMLImageElement;
const image2 = document.getElementById('output-image-2') as HTMLImageElement;
const audio = document.getElementById('output-audio') as HTMLAudioElement;

let isCrossfadeToggle = false;
let lastPath: string | null = null;

[video, audio].forEach(media => {
    media.addEventListener('error', () => {
        console.error('Output Media error:', media.error);
    });
});

// @ts-ignore
window.electronAPI.onSyncPlayback((event, data) => {
    if (data.type === 'load') {
        if (data.mediaType !== 'image' && data.mediaType !== 'slideshow') {
            image1.classList.add('hidden');
            image2.classList.add('hidden');
            lastPath = null;
        }

        if (data.mediaType !== 'video') {
            video.classList.add('hidden');
            video.pause();
        }

        if (data.mediaType !== 'audio') {
            audio.classList.add('hidden');
            audio.pause();
        }

        if (data.mediaType === 'video') {
            video.src = `media://local/${data.path}`;
            video.classList.remove('hidden');
            if (data.currentTime) video.currentTime = data.currentTime;
            if (data.playing) video.play().catch(console.error);
        } else if (data.mediaType === 'image' || data.mediaType === 'slideshow') {
            if (data.path === lastPath) return;

            const nextImg = isCrossfadeToggle ? image1 : image2;
            const currImg = isCrossfadeToggle ? image2 : image1;

            nextImg.src = `media://local/${data.path}`;
            nextImg.classList.remove('hidden');

            // Crossfade
            setTimeout(() => {
                nextImg.style.opacity = '1';
                currImg.style.opacity = '0';
                isCrossfadeToggle = !isCrossfadeToggle;
                lastPath = data.path;
            }, 50);
        } else if (data.mediaType === 'audio') {
            audio.src = `media://local/${data.path}`;
            audio.classList.remove('hidden');
            if (data.currentTime) audio.currentTime = data.currentTime;
            if (data.playing) audio.play().catch(console.error);
        }
    } else if (data.type === 'play') {
        if (!video.classList.contains('hidden')) video.play();
        if (!audio.classList.contains('hidden')) audio.play();
    } else if (data.type === 'pause') {
        if (!video.classList.contains('hidden')) video.pause();
        if (!audio.classList.contains('hidden')) audio.pause();
    } else if (data.type === 'seek') {
        if (!video.classList.contains('hidden')) video.currentTime = data.time;
        if (!audio.classList.contains('hidden')) audio.currentTime = data.time;
    } else if (data.type === 'volume') {
        const gain = data.volumeGain ?? 1;
        video.volume = Math.min(1, data.volume * gain);
        audio.volume = Math.min(1, data.volume * gain);
    }

    if (data.fitMode) {
        video.style.objectFit = data.fitMode;
        image1.style.objectFit = data.fitMode;
        image2.style.objectFit = data.fitMode;
    }

    if (data.fadeDuration) {
        const dur = data.fadeDuration / 1000;
        image1.style.transitionDuration = `${dur}s`;
        image2.style.transitionDuration = `${dur}s`;
    }
});
