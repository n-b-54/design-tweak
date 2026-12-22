import {defineConfig} from 'design-tweak/config'

/** Every option, with made-up values. All of them are optional. */
export default defineConfig({
  // Smallest first. With the Tokens panel, `key` is the mode name in tokens.json.
  breakpoints: [
    {key: 'Mobile', label: 'Mobile', short: 'M', max: 767, snap: 390},
    {key: 'Tablet', label: 'Tablet', short: 'T', max: 1023, snap: 834},
    // `inherits`: uses Desktop's token values until it has its own
    {key: 'Laptop', label: 'Laptop', short: 'L', max: 1439, snap: 1280, inherits: 'Desktop'},
    // `base`: styled by the base CSS rule, with no media query
    {key: 'Desktop', label: 'Desktop', short: 'D', max: 1919, snap: 1600, base: true},
    {key: 'Wide', label: 'Wide', short: 'W', max: null, snap: 1920},
  ],
  classPrefix: 'app-',
  endpoint: '/api/design-tools',
  tokensEndpoint: '/api/design-tools/tokens',
  // token-name prefix → label, in display order
  tokenGroups: {
    'font-size': 'Type',
    'space': 'Space',
    'container': 'Containers',
  },
  // Extra instructions for the coding agent
  agentNotes: {
    elements: `- The CSS is in app/globals.css, under the element's app-* classes.`,
    tokens: `- Edit the values in tokens.json, then run \`npm run tokens\` and check app/tokens.css changed as expected.`,
  },
})
