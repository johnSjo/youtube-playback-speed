// Part of the caption-sync sub-module (see caption-sync.js).
//
// Runs in the page's own context (manifest "world": "MAIN") because that is the
// only place where YouTube's network calls can be seen. It does one thing: when
// the player downloads a caption track, hand a copy of the text to
// caption-sync.js through window.postMessage. YouTube requires a token on
// caption URLs, so the extension cannot download captions itself; it reuses the
// download the player already made.

(() => {
  const CAPTION_URL_PART = '/api/timedtext';
  const MESSAGE_TYPE = 'yt-caption-sync:track';

  function send(url, text) {
    if (text) {
      window.postMessage({ type: MESSAGE_TYPE, url, text }, window.location.origin);
    }
  }

  function isCaptionUrl(url) {
    return typeof url === 'string' && url.includes(CAPTION_URL_PART);
  }

  const originalFetch = window.fetch;

  window.fetch = function (input, init) {
    const promise = originalFetch.call(this, input, init);
    const url = typeof input === 'string' ? input : input?.url;

    if (isCaptionUrl(url)) {
      // Read a clone, so the player still gets an unread response.
      promise
        .then((response) => response.clone().text())
        .then((text) => send(new URL(url, location.href).href, text))
        .catch(() => {});
    }

    return promise;
  };

  const originalOpen = XMLHttpRequest.prototype.open;

  XMLHttpRequest.prototype.open = function (method, url, ...rest) {
    if (isCaptionUrl(String(url))) {
      this.addEventListener('load', () => {
        if (this.responseType === '' || this.responseType === 'text') {
          send(new URL(String(url), location.href).href, this.responseText);
        }
      });
    }

    return originalOpen.call(this, method, url, ...rest);
  };
})();
