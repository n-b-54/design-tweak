/**
 * Colours and type for every overlay, as CSS custom properties.
 * Mirrors the "Design Tweak" variable collection on the Figma Tweak page (00 · Styleguide).
 * Blue (--dt-change) always means "this has changed"; tag colours only mark detected tags.
 */
export const THEME_CSS = `
#dt-comment, #dt-tweak, #dt-launcher {
  /* type: SF Pro (system) everywhere, JetBrains Mono for token names and values */
  --dt-font: -apple-system, BlinkMacSystemFont, "SF Pro Text", "SF Pro", system-ui, sans-serif;
  --dt-mono: "JetBrains Mono", ui-monospace, "SF Mono", Menlo, monospace;
  /* surfaces */
  --dt-panel: #141414;
  --dt-inset: #0d0d0d;
  --dt-field: #191919;
  --dt-input: #171717;
  --dt-input-line: #1d1d1d;
  --dt-chip: #202020;
  --dt-chip-on: #262626;
  --dt-close: #232323;
  --dt-min: #1a1a1a;
  --dt-row: rgb(255 255 255 / .03);
  --dt-hover: rgb(255 255 255 / .05);
  --dt-active: rgb(255 255 255 / .08);
  --dt-border: rgb(255 255 255 / .04);
  --dt-line: rgb(255 255 255 / .12);
  /* text */
  --dt-text: #f5f5f5;
  --dt-text-2: #c8c8c8;
  --dt-text-btn: #d4d4d4;
  --dt-text-3: #a3a3a3;
  --dt-text-x: #9a9a9a;
  --dt-text-dim: #828282;
  --dt-text-ph: #737373;
  --dt-text-4: #6b6b6b;
  --dt-inverse: #ffffff;
  --dt-inverse-text: #141414;
  /* meaning */
  --dt-change: #78c0ff;
  --dt-change-soft: rgb(120 192 255 / .16);
  --dt-tag-animation: #fa4d4d;
  --dt-tag-spacing: #f48034;
  --dt-tag-sizing: #2cb75c;
  --dt-danger: #fa4d4d;
  --dt-danger-soft: rgb(250 77 77 / .15);
  --dt-success: #2cb75c;
  --dt-shadow: 0 12px 40px rgb(0 0 0 / .53);
}
`
