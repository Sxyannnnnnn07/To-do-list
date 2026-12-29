const mediaShell = document.getElementById('mediaShell');
const albumWrap = document.getElementById('albumWrap');
const albumAmbient = document.getElementById('albumAmbient');
const albumImg = document.getElementById('albumImg');
const albumPlaceholder = document.getElementById('albumPlaceholder');
const mediaSourceLabel = document.getElementById('mediaSourceLabel');
const eqBars = document.getElementById('eqBars');
const mediaTitle = document.getElementById('mediaTitle');
const mediaArtist = document.getElementById('mediaArtist');
const mediaTime = document.getElementById('mediaTime');
const mediaSeekWrap = document.getElementById('mediaSeekWrap');
const mediaProgressTrack = document.getElementById('mediaProgressTrack');
const mediaProgressFill = document.getElementById('mediaProgressFill');
const prevBtn = document.getElementById('prevBtn');
const playPauseBtn = document.getElementById('playPauseBtn');
const nextBtn = document.getElementById('nextBtn');
const mediaPinBtn = document.getElementById('mediaPinBtn');
const mediaHideBtn = document.getElementById('mediaHideBtn');

const PLAY_SVG = '<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>';
const PAUSE_SVG = '<svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="4" width="4" height="16" rx="1"/><rect x="14" y="4" width="4" height="16" rx="1"/></svg>';

let widgetState = { theme: 'dark', alwaysOnTop: false };
let lastMedia = { active: false, status: 'stopped', position: 0, duration: 0 };
let lastThumb = '';
let isScrubbing = false;
let scrubTargetSec = 0;

function formatSec(sec) {
  const s = Math.max(0, Math.floor(sec || 0));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${String(r).padStart(2, '0')}`;
}

function renderProgress() {
  if (!lastMedia.active || !lastMedia.duration) {
    mediaProgressFill.style.width = '0%';
    mediaTime.textContent = '';
    return;
  }
  const pos = Math.min(lastMedia.position, lastMedia.duration);
  const pct = Math.max(0, Math.min(100, (pos / lastMedia.duration) * 100));
  mediaProgressFill.style.width = `${pct}%`;
  mediaTime.textContent = `${formatSec(pos)} / ${formatSec(lastMedia.duration)}`;
}

function renderMedia(data) {
  if (!data || isScrubbing) return;
  lastMedia = { ...data };

  const isPlaying = data.active && data.status === 'playing';
  mediaShell.classList.toggle('is-playing', isPlaying);
  eqBars.classList.toggle('hidden', !isPlaying);
  playPauseBtn.innerHTML = isPlaying ? PAUSE_SVG : PLAY_SVG;

  if (!data.active) {
    mediaSourceLabel.textContent = 'Spotify';
    mediaTitle.textContent = 'ยังไม่มีเพลงกำลังเล่น';
    mediaArtist.textContent = 'เปิด Spotify เพื่อควบคุมจากเดสก์ท็อป';
    albumImg.classList.add('hidden');
    albumPlaceholder.classList.remove('hidden');
    mediaShell.classList.remove('has-art');
    lastThumb = '';
    renderProgress();
    return;
  }

  mediaSourceLabel.textContent = data.source || 'Media';
  mediaTitle.textContent = data.title || 'ไม่ทราบชื่อเพลง';
  mediaArtist.textContent = data.artist || data.album || '';

  if (data.thumbnail && data.thumbnail !== lastThumb) {
    lastThumb = data.thumbnail;
    albumImg.src = data.thumbnail;
    albumImg.classList.remove('hidden');
    albumPlaceholder.classList.add('hidden');
    albumAmbient.style.backgroundImage = `url("${data.thumbnail}")`;
    mediaShell.classList.add('has-art');
  } else if (!data.thumbnail) {
    lastThumb = '';
    albumImg.classList.add('hidden');
    albumPlaceholder.classList.remove('hidden');
    mediaShell.classList.remove('has-art');
  }

  renderProgress();
}

function applyState(s) {
  if (!s) return;
  widgetState.theme = s.theme === 'dark' ? 'dark' : 'light';
  widgetState.alwaysOnTop = Boolean(s.alwaysOnTop);
  document.documentElement.setAttribute('data-theme', widgetState.theme);
  mediaPinBtn.classList.toggle('active', widgetState.alwaysOnTop);
}

// Click album cover to open / focus Spotify app
albumWrap.addEventListener('click', () => {
  window.widgetAPI.openSpotify();
});

// Interactive Click & Drag Seek Bar
function computeSeekSeconds(clientX) {
  if (!lastMedia.active || !lastMedia.duration) return null;
  const rect = mediaProgressTrack.getBoundingClientRect();
  if (!rect.width) return null;
  const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
  return Math.round(ratio * lastMedia.duration);
}

mediaSeekWrap.addEventListener('mousedown', (e) => {
  if (e.button !== 0) return;
  const sec = computeSeekSeconds(e.clientX);
  if (sec === null) return;
  e.preventDefault();
  isScrubbing = true;
  scrubTargetSec = sec;
  lastMedia.position = sec;
  mediaSeekWrap.classList.add('is-scrubbing');
  renderProgress();
});

window.addEventListener('mousemove', (e) => {
  if (!isScrubbing) return;
  const sec = computeSeekSeconds(e.clientX);
  if (sec === null) return;
  scrubTargetSec = sec;
  lastMedia.position = sec;
  renderProgress();
});

window.addEventListener('mouseup', () => {
  if (!isScrubbing) return;
  isScrubbing = false;
  mediaSeekWrap.classList.remove('is-scrubbing');
  window.widgetAPI.seekMedia(scrubTargetSec);
});

playPauseBtn.addEventListener('click', () => window.widgetAPI.mediaCommand('playpause'));
nextBtn.addEventListener('click', () => window.widgetAPI.mediaCommand('next'));
prevBtn.addEventListener('click', () => window.widgetAPI.mediaCommand('prev'));

mediaPinBtn.addEventListener('click', async () => {
  const next = await window.widgetAPI.setAlwaysOnTop(!widgetState.alwaysOnTop);
  applyState(next);
});

mediaHideBtn.addEventListener('click', () => {
  window.widgetAPI.hideWidget('media');
});

window.widgetAPI.onStateUpdated((next) => applyState(next));
window.widgetAPI.onMediaUpdate((data) => renderMedia(data));

// Smoothly tick local progress every second while playing
setInterval(() => {
  if (!isScrubbing && lastMedia.active && lastMedia.status === 'playing' && lastMedia.duration > 0) {
    lastMedia.position = Math.min(lastMedia.duration, (lastMedia.position || 0) + 1);
    renderProgress();
  }
}, 1000);

window.widgetAPI.getState().then(applyState);
window.widgetAPI.getMediaState().then(renderMedia);
