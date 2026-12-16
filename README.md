# YouTube Playback Speed

A tiny Chromium extension that plays YouTube videos at **2.5x** by default and
lets you change the speed with `<` and `>`. It runs on `www.youtube.com` watch
pages only.

## Install (Brave, Chrome, Edge)

1. Open `brave://extensions` and turn on **Developer mode**.
2. Click **Load unpacked** and select this folder.
3. Reload any open YouTube tabs.

Unpacked extensions don't sync between machines, so repeat this on each one.

## Use

- Every new video starts at 2.5x.
- `>` speeds up and `<` slows down, in steps of 0.25, from 0.25x up to 4x.
  YouTube's own shortcut stops at 2x; this one replaces it.
- A change only lasts for the current video. The next video starts at 2.5x
  again.
- A small box in the top left shows the speed for 3 seconds after any change.

Nothing is stored, and the keys are ignored while you type in a text field.

To change the default speed, step, limits or how long the box shows, edit the
constants at the top of `content.js` and reload the extension.

## How it works

`content.js` listens for the player's media events, so it reacts when a video
loads and does not poll. When YouTube restores its own saved speed right after a
video loads, the script puts its speed back; a speed change later than that
(for example from YouTube's own menu) is treated as yours and kept for the
video.

## Captions at high speed

YouTube's own captions lag above 2x. While the speed is above 2x, captions are
on and no ad is playing, `caption-sync.js` hides YouTube's caption box and draws
the same captions itself, checking the video time on every animation frame. It
copies the font, colors and position from YouTube's own captions, so your
caption settings still apply. At 2x or below, YouTube's captions are untouched.

YouTube does not let the extension download captions itself (it needs a token),
so `caption-sync-capture.js` runs in the page and copies the caption track the
player downloads. If nothing is captured, YouTube's own captions stay as they
are. To remove the feature, delete both files and the first `content_scripts`
block in `manifest.json`. Set `CAPTION_DEBUG = true` in `caption-sync.js` to log
captured tracks in the console.

It depends on undocumented YouTube page details, so a YouTube update could break
it. If `<` and `>` do nothing, or both YouTube and this extension change the
speed, the player markup or keyboard handling has probably changed.
