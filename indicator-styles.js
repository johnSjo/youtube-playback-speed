// Styles for the small speed indicator built in content.js.
//
// Kept in a JS file, not a .css file, because the indicator lives in a shadow
// root: page stylesheets (including the manifest's "css" field) cannot reach
// inside it. Both scripts share one scope, so the constant below is visible to
// content.js. The manifest must list this file first.

const YT_PLAYBACK_SPEED_INDICATOR_CSS = `
  .indicator {
    padding: 6px 12px;
    border-radius: 8px;
    background: rgba(20, 20, 20, 0.92);
    color: #fff;
    font: 600 16px/1.2 system-ui, sans-serif;
    box-shadow: 0 4px 16px rgba(0, 0, 0, 0.5);
  }
`;
