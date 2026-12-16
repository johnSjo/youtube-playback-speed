# Notes

What has been checked in a real browser, what has not, and what was left out on
purpose.

## Verified in the browser (2026-12-14)

- `<` and `>` change the speed in 0.25 steps and YouTube's own handler does not
  interfere (the speed does not jump back toward 2x).
- Audio keeps playing at every speed up to the 4x cap (`MAX_RATE`).
- The speed box shows at the top left.
- A video that autoplays after another starts at 2.5x again.

## Verified in the browser (2026-12-16, caption sync)

- Above 2x the overlay replaces YouTube's captions and keeps up with the speech.
- It copies YouTube's caption look and position.
- Overlapping cues show only the newest one, so words do not appear early.
- The box no longer jumps between two and four lines (the width is a fixed 90%
  of the player, not copied from YouTube's box).

## Not verified

- **Caption sync on auto-generated (rolling) captions.** The two-line stacking
  (`STACK_MAX_CHARS`) was meant for them but only checked on one video.
- **Caption sync in fullscreen and with captions turned on or off mid-video.**
- **Videos where captions arrive inside the video stream** instead of through
  `/api/timedtext`. Nothing is captured then, and YouTube's captions stay.

- **The box in fullscreen.** The script moves it into the fullscreen element,
  but this was not tried (fullscreen is rarely used).
- **Whether the 1.5 s window (`SETTLE_MS`) is needed.** It undoes YouTube
  restoring its own saved speed right after a video loads. Autoplay worked, so
  YouTube may not do this at all. It does no harm, but it can be removed if it
  turns out to be unnecessary.

## Left out on purpose

- **Remembering a speed across videos or sessions.** By design, every new video
  starts at the default.
- **YouTube Music, Shorts, embeds and the home page previews.** Only
  `www.youtube.com/watch` is handled, since only that is tested.
- **Ads.** An ad playing in the same player gets the same speed as the video.
