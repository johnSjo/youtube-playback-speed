// Plays every YouTube video at DEFAULT_RATE and lets < and > change the speed
// in RATE_STEP steps (YouTube's own shortcut stops at 2x). A change only lasts
// for the current video: the next video starts at DEFAULT_RATE again. To change
// the numbers, edit them here and reload the extension at brave://extensions.
//
// Runs as a normal (isolated) content script: the <video> element and its
// playbackRate are reachable without access to the page's own scripts.

const DEFAULT_RATE = 2.5;
const RATE_STEP = 0.25;
const MIN_RATE = 0.25;
const MAX_RATE = 4;
// When a video loads, YouTube may restore its own saved speed. Speed changes we
// did not make inside this window are undone. Later ones count as yours.
const SETTLE_MS = 1500;
const INDICATOR_MS = 3000;

// The speed we want for the video that is currently loaded.
let current = { videoId: null, rate: DEFAULT_RATE, loadedAt: 0 };

function isWatchPage() {
  return location.pathname === '/watch';
}

function getVideoId() {
  return new URLSearchParams(location.search).get('v');
}

function getMainVideo() {
  return document.querySelector('#movie_player video');
}

function isMainVideo(element) {
  return (
    isWatchPage() &&
    element instanceof HTMLVideoElement &&
    element.closest('#movie_player') !== null
  );
}

// The next speed on the RATE_STEP grid above (direction 1) or below (-1) the
// given one, kept within MIN_RATE and MAX_RATE.
function stepRate(rate, direction) {
  const steps = rate / RATE_STEP;
  const next =
    direction > 0
      ? (Math.floor(steps + 1e-9) + 1) * RATE_STEP
      : (Math.ceil(steps - 1e-9) - 1) * RATE_STEP;

  return Math.min(MAX_RATE, Math.max(MIN_RATE, next));
}

function isTyping(target) {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable ||
      ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName))
  );
}

// --- Indicator --------------------------------------------------------------
//
// A small fixed box at the top left, inside a shadow root so YouTube's CSS
// cannot touch it. It ignores the mouse, and moves into the fullscreen element
// when there is one, otherwise fullscreen would hide it.

let indicator = null; // { host, text }
let hideTimer = 0;

function createIndicator() {
  const host = document.createElement('div');
  host.style.cssText =
    'position:fixed;top:72px;left:16px;z-index:2147483647;pointer-events:none;';

  const root = host.attachShadow({ mode: 'open' });
  const sheet = new CSSStyleSheet();

  sheet.replaceSync(YT_PLAYBACK_SPEED_INDICATOR_CSS); // from indicator-styles.js
  root.adoptedStyleSheets = [sheet];

  const text = document.createElement('div');
  text.className = 'indicator';
  root.append(text);

  return { host, text };
}

function showIndicator(rate) {
  indicator ??= createIndicator();

  const parent = document.fullscreenElement ?? document.body;

  if (indicator.host.parentElement !== parent) {
    parent.append(indicator.host);
  }

  indicator.text.textContent = `${Number(rate.toFixed(2))}x`;
  indicator.host.style.display = '';

  clearTimeout(hideTimer);
  hideTimer = setTimeout(() => {
    indicator.host.style.display = 'none';
  }, INDICATOR_MS);
}

// --- Speed logic ------------------------------------------------------------

// A video (or an ad in the same player) has loaded its metadata. Decide the
// speed for it: DEFAULT_RATE for a new video id, otherwise whatever we want for
// the current one, so a speed you picked survives an ad break.
function onMediaLoaded(video) {
  const videoId = getVideoId();

  if (!videoId) {
    return;
  }

  if (videoId !== current.videoId) {
    current = { videoId, rate: DEFAULT_RATE, loadedAt: 0 };
  }

  current.loadedAt = Date.now();
  video.playbackRate = current.rate;
  showIndicator(current.rate);
}

// Fires for our own changes too (the rate then equals current.rate and is
// ignored), and for changes by YouTube or by you through its own speed menu.
function onRateChange(event) {
  const video = event.target;

  if (!isMainVideo(video) || video.playbackRate === current.rate) {
    return;
  }

  if (Date.now() - current.loadedAt < SETTLE_MS) {
    video.playbackRate = current.rate; // YouTube restoring its saved speed
    return;
  }

  current.rate = video.playbackRate;
  showIndicator(current.rate);
}

function onKeyDown(event) {
  if (!isWatchPage() || event.ctrlKey || event.altKey || event.metaKey) {
    return;
  }

  // event.key is the typed character, so this works on any keyboard layout.
  const direction = event.key === '>' ? 1 : event.key === '<' ? -1 : 0;
  const video = getMainVideo();

  if (!direction || !video || isTyping(event.target)) {
    return;
  }

  // Take over from YouTube's own handler, which stops at 2x.
  event.preventDefault();
  event.stopImmediatePropagation();

  const videoId = getVideoId();

  if (videoId !== current.videoId) {
    current = { videoId, rate: video.playbackRate, loadedAt: 0 };
  }

  current.rate = stepRate(video.playbackRate, direction);
  video.playbackRate = current.rate;
  showIndicator(current.rate);
}

// Media events do not bubble, but a capture listener on the document still sees
// them, whichever <video> element YouTube is using at the moment.
document.addEventListener(
  'loadedmetadata',
  (event) => {
    if (isMainVideo(event.target)) {
      onMediaLoaded(event.target);
    }
  },
  true,
);
document.addEventListener('ratechange', onRateChange, true);
window.addEventListener('keydown', onKeyDown, true);

// The video may have loaded before this script did, so no event will come.
const existingVideo = getMainVideo();

if (existingVideo && isMainVideo(existingVideo) && existingVideo.readyState >= 1) {
  onMediaLoaded(existingVideo);
}
