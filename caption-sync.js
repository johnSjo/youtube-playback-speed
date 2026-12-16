// Caption sub-module. At high playback speeds YouTube's own captions lag,
// because the player only notices a cue change a moment after it happens, and
// at 2.5x that moment is several words long. While the speed is above
// SYNC_ABOVE_RATE this draws the captions itself, checking the video time on
// every animation frame, and hides YouTube's caption box. At or below that
// speed, or when no caption data has been captured, YouTube's own captions stay
// as they are.
//
// The caption text comes from caption-sync-capture.js, which copies the track
// the player downloads. Nothing here talks to the network.
//
// Runs as a normal (isolated) content script, after content.js, and uses its
// helpers (getMainVideo, getVideoId, isWatchPage).

const SYNC_ABOVE_RATE = 2;
const CAPTION_DEBUG = false;
const CAPTION_MESSAGE_TYPE = 'yt-caption-sync:track';
const HIDE_NATIVE_ATTRIBUTE = 'data-caption-sync';
// Two overlapping cues are shown together only if both fit in about this many
// characters (one short line each).
const STACK_MAX_CHARS = 80;
// How often the look of YouTube's own captions is read again.
const NATIVE_LOOK_REFRESH_MS = 250;

// { videoId, cues: [{ start, end, text }] } sorted by start, times in ms.
let captionTrack = null;
let captionFrame = 0;
let captionOverlay = null; // { host, plate, player }

function captionLog(...args) {
  if (CAPTION_DEBUG) {
    console.debug('[caption-sync]', ...args);
  }
}

// --- Parsing ----------------------------------------------------------------

// YouTube's json3 format: { events: [{ tStartMs, dDurationMs, segs: [{ utf8 }] }] }.
function parseJson3(text) {
  const cues = [];

  for (const event of JSON.parse(text).events ?? []) {
    const line = (event.segs ?? []).map((seg) => seg.utf8 ?? '').join('').trim();

    if (line && event.tStartMs !== undefined) {
      cues.push({
        start: event.tStartMs,
        end: event.tStartMs + (event.dDurationMs ?? 0),
        text: line,
      });
    }
  }

  return cues;
}

// The XML formats: <p t="ms" d="ms"> (srv3) or <text start="s" dur="s"> (older).
function parseXml(text) {
  const doc = new DOMParser().parseFromString(text, 'text/xml');
  const cues = [];

  for (const node of doc.querySelectorAll('p, text')) {
    const isSeconds = node.tagName === 'text';
    const scale = isSeconds ? 1000 : 1;
    const start = Number(node.getAttribute(isSeconds ? 'start' : 't')) * scale;
    const duration = Number(node.getAttribute(isSeconds ? 'dur' : 'd')) * scale;
    const line = node.textContent.trim();

    if (line && Number.isFinite(start)) {
      cues.push({ start, end: start + (duration || 0), text: line });
    }
  }

  return cues;
}

function parseCues(text) {
  const cues = text.trimStart().startsWith('{') ? parseJson3(text) : parseXml(text);

  return cues.sort((a, b) => a.start - b.start);
}

// --- Overlay ----------------------------------------------------------------

function getPlayer() {
  return document.querySelector('#movie_player');
}

function ensureNativeHidingStyle() {
  if (document.getElementById('caption-sync-style')) {
    return;
  }

  const style = document.createElement('style');

  style.id = 'caption-sync-style';
  style.textContent = `#movie_player[${HIDE_NATIVE_ATTRIBUTE}] .ytp-caption-window-container { opacity: 0 !important; }`;
  document.head.append(style);
}

// How YouTube draws its own captions, read from its (hidden) caption box so
// ours matches whatever caption style is set in YouTube's settings. The width
// is not copied: YouTube's box is only as wide as its current text, so a width
// measured on a short caption would make the next, longer one wrap.
// null until YouTube has shown a caption at least once.
let nativeLook = null;
let nativeLookReadAt = 0;

function readNativeLook(player) {
  const now = performance.now();

  if (now - nativeLookReadAt < NATIVE_LOOK_REFRESH_MS) {
    return;
  }

  const segment = player.querySelector('.ytp-caption-segment');
  const captionWindow = segment?.closest('.caption-window');

  if (!segment || !captionWindow) {
    return;
  }

  const style = getComputedStyle(segment);
  const alignSource = segment.closest('.captions-text') ?? captionWindow;
  const windowRect = captionWindow.getBoundingClientRect();
  const playerRect = player.getBoundingClientRect();

  nativeLookReadAt = now;
  nativeLook = {
    fontSize: style.fontSize,
    fontFamily: style.fontFamily,
    color: style.color,
    fontWeight: style.fontWeight,
    lineHeight: style.lineHeight,
    background: style.backgroundColor,
    padding: style.padding,
    borderRadius: style.borderRadius,
    textAlign: getComputedStyle(alignSource).textAlign,
    bottom: Math.max(0, playerRect.bottom - windowRect.bottom),
  };
}

// A strip near the bottom of the player, inside a shadow root so YouTube's CSS
// cannot touch it. It ignores the mouse, and lives inside the player, so it
// stays visible in fullscreen.
function createCaptionOverlay(player) {
  const host = document.createElement('div');

  host.style.cssText =
    'position:absolute;left:0;right:0;z-index:60;pointer-events:none;' +
    'display:flex;justify-content:center;';

  const root = host.attachShadow({ mode: 'open' });
  const style = document.createElement('style');

  style.textContent = `
    .text {
      max-width: 90%;
      color: var(--color, #fff);
      font: var(--weight, 400) var(--size, 24px)/var(--line-height, 1.3)
        var(--family, Roboto, Arial, sans-serif);
      text-align: var(--align, center);
      white-space: pre-line;
    }
    /* An inline plate that is cut per line, so each wrapped line gets its own
       tight, rounded background like YouTube's, instead of one big block. */
    .plate {
      padding: var(--padding, 0.1em 0.3em);
      background: var(--background, rgba(8, 8, 8, 0.75));
      border-radius: var(--radius, 0.15em);
      -webkit-box-decoration-break: clone;
      box-decoration-break: clone;
    }
    .plate:empty { display: none; }
  `;

  const text = document.createElement('div');
  const plate = document.createElement('span');

  text.className = 'text';
  plate.className = 'plate';
  text.append(plate);
  root.append(style, text);
  player.append(host);

  return { host, plate, player };
}

// Copy YouTube's caption look onto our box, or use a guess scaled to the player
// until YouTube has shown a caption to copy from.
function applyLook(player) {
  const { host } = captionOverlay;

  readNativeLook(player);

  if (nativeLook) {
    host.style.bottom = `${nativeLook.bottom}px`;
    host.style.setProperty('--size', nativeLook.fontSize);
    host.style.setProperty('--family', nativeLook.fontFamily);
    host.style.setProperty('--color', nativeLook.color);
    host.style.setProperty('--background', nativeLook.background);
    host.style.setProperty('--weight', nativeLook.fontWeight);
    host.style.setProperty('--line-height', nativeLook.lineHeight);
    host.style.setProperty('--padding', nativeLook.padding);
    host.style.setProperty('--radius', nativeLook.borderRadius);
    host.style.setProperty('--align', nativeLook.textAlign);
  } else {
    host.style.bottom = '12%';
    host.style.setProperty('--size', `${Math.max(14, player.clientHeight * 0.045)}px`);
  }
}

function showCaption(player, line) {
  if (captionOverlay && captionOverlay.player !== player) {
    captionOverlay.host.remove();
    captionOverlay = null;
  }

  captionOverlay ??= createCaptionOverlay(player);

  if (captionOverlay.host.parentElement !== player) {
    player.append(captionOverlay.host);
  }

  applyLook(player);
  captionOverlay.plate.textContent = line;
}

// Give the captions back to YouTube: show its box again and empty ours.
function releaseNativeCaptions(player) {
  player.removeAttribute(HIDE_NATIVE_ATTRIBUTE);

  if (captionOverlay) {
    captionOverlay.plate.textContent = '';
  }
}

// --- Sync loop --------------------------------------------------------------

function captionsAreOn(player) {
  return (
    player.querySelector('.ytp-subtitles-button')?.getAttribute('aria-pressed') ===
    'true'
  );
}

// The caption for the given time. Cues often overlap: the next one starts
// before the previous one has ended, and YouTube then shows only the newer one.
// Showing both would put words on screen before they are spoken. The exception
// is rolling auto-captions, where each cue is one short line and the two newest
// stack into the usual two lines.
function activeCaptionText(timeMs) {
  const active = [];

  for (const cue of captionTrack.cues) {
    if (cue.start > timeMs) {
      break;
    }

    if (cue.end > timeMs) {
      active.push(cue.text);
    }
  }

  const newest = active.at(-1) ?? '';
  const previous = active.at(-2);

  if (previous && previous.length + newest.length <= STACK_MAX_CHARS) {
    return `${previous}\n${newest}`;
  }

  return newest;
}

function updateCaptions() {
  captionFrame = 0;

  const player = getPlayer();
  const video = getMainVideo();

  if (!player || !video) {
    return;
  }

  const usable =
    isWatchPage() &&
    captionTrack?.videoId === getVideoId() &&
    video.playbackRate > SYNC_ABOVE_RATE &&
    !player.classList.contains('ad-showing') &&
    captionsAreOn(player);

  if (!usable) {
    releaseNativeCaptions(player);
    return;
  }

  ensureNativeHidingStyle();
  player.setAttribute(HIDE_NATIVE_ATTRIBUTE, '');
  showCaption(player, activeCaptionText(video.currentTime * 1000));

  // While paused nothing moves, so one draw is enough; events restart the loop.
  if (!video.paused) {
    scheduleCaptionUpdate();
  }
}

function scheduleCaptionUpdate() {
  if (!captionFrame) {
    captionFrame = requestAnimationFrame(updateCaptions);
  }
}

// --- Wiring -----------------------------------------------------------------

window.addEventListener('message', (event) => {
  const data = event.data;

  if (event.source !== window || data?.type !== CAPTION_MESSAGE_TYPE) {
    return;
  }

  try {
    const videoId = new URL(data.url).searchParams.get('v');
    const cues = parseCues(data.text);

    if (videoId && cues.length) {
      captionTrack = { videoId, cues };
      captionLog('captured', cues.length, 'cues for', videoId);
      scheduleCaptionUpdate();
    }
  } catch (error) {
    captionLog('could not parse captions', error);
  }
});

for (const type of ['play', 'playing', 'pause', 'seeked', 'ratechange', 'loadedmetadata']) {
  document.addEventListener(type, scheduleCaptionUpdate, true);
}

// The CC button and the "c" key change the state without any media event.
document.addEventListener(
  'click',
  (event) => {
    if (event.target instanceof Element && event.target.closest('.ytp-subtitles-button')) {
      setTimeout(scheduleCaptionUpdate, 50);
    }
  },
  true,
);
window.addEventListener(
  'keydown',
  (event) => {
    if (event.key === 'c') {
      setTimeout(scheduleCaptionUpdate, 50);
    }
  },
  true,
);

scheduleCaptionUpdate();
