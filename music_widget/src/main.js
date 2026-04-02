// ─────────────────────────────────────────────────────────────────────────────
// app.js — Music Widget
//
// HOW THIS WORKS:
//   1. Canvas draws the iPod base pixel art (background only)
//   2. #overlay sits on top at exactly the same size
//   3. JS polls Tauri every 2s to get the current track from SMTC
//   4. Button clicks invoke Tauri commands to control Apple Music
//
// TAURI NOTE:
//   When running in the browser (for testing), invoke() is stubbed below
//   with fake data. When running inside Tauri, swap in the real import.
// ─────────────────────────────────────────────────────────────────────────────


// ── Tauri invoke ─────────────────────────────────────────────────────────────
// When you're ready to run inside Tauri, replace this block with:
//   import { invoke } from '@tauri-apps/api/tauri'
//
// For now this stub lets you develop and test in a plain browser.

const TAURI_AVAILABLE = window.__TAURI__ !== undefined;

async function invoke(command, args = {}) {
    if (TAURI_AVAILABLE) {
        // Real Tauri call — talks to your Rust backend
        return window.__TAURI__.invoke(command, args);
    }

    // ── Browser stub — fake data for UI development ──
    console.log(`[stub] invoke('${command}', ${JSON.stringify(args)})`);

    if (command === 'get_current_track') {
        return {
            title:      'Flowers',
            artist:     'Miley Cyrus',
            album:      'Endless Summer Vacation',
            position:   47,   // seconds into the track
            duration:   200,  // total seconds
            is_playing: true,
            thumbnail:  null, // in Tauri this will be a base64 data URL
        };
    }
    // All control commands return nothing
    return null;
}


// ── State ─────────────────────────────────────────────────────────────────────
let currentVolume = 0.8;  // 0.0 – 1.0
let isPlaying     = false;


// ── Canvas: draw the iPod base ────────────────────────────────────────────────
// The canvas only draws the static iPod body image.
// All interactive elements are in the #overlay div on top.

const canvas    = document.getElementById('widget');
const ctx       = canvas.getContext('2d');
const container = document.getElementById('widget-container');
const overlay   = document.getElementById('overlay');

const ipodImg = new Image();
ipodImg.src   = '../img/IPod.png';

// How wide you want the widget (in logical pixels). Adjust freely.
const TARGET_WIDTH = 460;

ipodImg.onload = () => {
    const scale       = TARGET_WIDTH / ipodImg.width;
    const targetHeight = Math.round(ipodImg.height * scale);

    // Draw the canvas at the scaled-down size
    canvas.width  = TARGET_WIDTH;
    canvas.height = targetHeight;
    ctx.drawImage(ipodImg, 0, 0, TARGET_WIDTH, targetHeight);

    // The overlay's children use absolute positions calibrated for the
    // original image dimensions — scale the whole overlay down to match.
    overlay.style.width           = ipodImg.width  + 'px';
    overlay.style.height          = ipodImg.height + 'px';
    overlay.style.transform       = `scale(${scale})`;
    overlay.style.transformOrigin = 'top left';

    // Resize the Tauri window to fit snugly (no-op in plain browser)
    if (window.__TAURI__?.window) {
        const win = window.__TAURI__.window.getCurrentWindow();
        win.setSize(new window.__TAURI__.dpi.LogicalSize(TARGET_WIDTH, targetHeight))
           .catch(() => {});
    }

    startPolling();
};

ipodImg.onerror = () => {
    console.error('Could not load IPod.png — check the path ../img/IPod.png');
};


// ── Track polling ─────────────────────────────────────────────────────────────
// Fetches the current track from Tauri (or the stub) every 2 seconds.

function startPolling() {
    refreshTrack();
    setInterval(refreshTrack, 2000);
}

async function refreshTrack() {
    try {
        const track = await invoke('get_current_track');
        updateUI(track);
    } catch (err) {
        console.error('get_current_track failed:', err);
    }
}


// ── UI update ─────────────────────────────────────────────────────────────────
// Takes a track object and updates every visual element.

function updateUI(track) {
    isPlaying = track.is_playing;

    // Song title + artist
    document.getElementById('song-title').textContent  = track.title  || 'Unknown';
    document.getElementById('song-artist').textContent = track.artist || '';

    // Album art — only update if we have a thumbnail
    if (track.thumbnail) {
        const img = document.getElementById('album-art');
        img.src   = track.thumbnail; // base64 data URL from Tauri
        img.style.display = 'block';
    }

    // Progress bar fill width (as a percentage)
    const pct = track.duration > 0
        ? (track.position / track.duration) * 100
        : 0;
    document.getElementById('progress-fill').style.width = pct + '%';

    // Move the progress thumb image to match
    const thumb = document.getElementById('progress-thumb');
    const track_el = document.getElementById('progress-wrap');
    if (thumb && track_el) {
        const trackWidth = track_el.offsetWidth;
        thumb.style.left = (pct / 100 * trackWidth - thumb.offsetWidth / 2) + 'px';
    }

}


// ── Button: play / pause ──────────────────────────────────────────────────────
document.getElementById('btn-playpause').addEventListener('click', async () => {
    await invoke('toggle_play_pause');
    // Refresh immediately instead of waiting 2s
    refreshTrack();
});


// ── Button: next track ────────────────────────────────────────────────────────
document.getElementById('btn-next').addEventListener('click', async () => {
    await invoke('next_track');
    // Small delay — Apple Music needs a moment to update its state
    setTimeout(refreshTrack, 300);
});


// ── Button: previous track ────────────────────────────────────────────────────
document.getElementById('btn-prev').addEventListener('click', async () => {
    await invoke('previous_track');
    setTimeout(refreshTrack, 300);
});


// ── Button: volume up ─────────────────────────────────────────────────────────
// Volume goes up by 10% per click, capped at 100%
document.getElementById('btn-volup').addEventListener('click', async () => {
    currentVolume = Math.min(1.0, currentVolume + 0.1);
    await invoke('set_volume', { level: currentVolume });
});


// ── Button: volume down ───────────────────────────────────────────────────────
// Volume goes down by 10% per click, floored at 0%
document.getElementById('btn-voldown').addEventListener('click', async () => {
    currentVolume = Math.max(0.0, currentVolume - 0.1);
    await invoke('set_volume', { level: currentVolume });
});


// ── Progress bar: click to seek ───────────────────────────────────────────────
// Clicking on the progress bar seeks to that position in the track.
document.getElementById('progress-wrap').addEventListener('click', async (e) => {
    const bar  = e.currentTarget;
    const rect = bar.getBoundingClientRect();
    const pct  = (e.clientX - rect.left) / rect.width; // 0.0 – 1.0

    // We need the current duration to calculate the seek position
    const track    = await invoke('get_current_track');
    const position = Math.floor(pct * track.duration); // in seconds

    await invoke('seek_to', { position });
    refreshTrack();
});
