import {defineConfig} from 'design-tweak/config'

/** GOOD ONE (good-one-studio) settings: the project this tool was extracted from. */
export default defineConfig({
  breakpoints: [
    {key: 'Mobile (767px)', label: 'Mobile', short: 'M', max: 767, snap: 390},
    {key: 'Ipad (991px)', label: 'iPad', short: 'I', max: 1279, snap: 834},
    {
      key: 'Laptop (1280 - 1728px)',
      label: 'Laptop',
      short: 'L',
      max: 1728,
      snap: 1440,
      inherits: 'Desktop (1920 - 1440px)',
    },
    {key: 'Desktop (1920 - 1440px)', label: 'Desktop', short: 'D', max: 1919, snap: 1800, base: true},
    {key: 'Desktop Wide (Above 1920px)', label: 'Wide', short: 'W', max: null, snap: 1920},
  ],
  classPrefix: 'go-',
  tokenGroups: {
    'containers': 'Containers',
    'font-size-main': 'Type: main',
    'font-size-serif': 'Type: serif',
    'font-size-note': 'Type: note',
    'font-size-button': 'Type: button',
    'font-size-nav': 'Type: nav',
    'font-size-footer': 'Type: footer',
    'space': 'Space',
    'section-space': 'Section space',
    'site': 'Site',
  },
  agentNotes: {
    elements: `- The CSS is in frontend/app/globals.css, under the element's go-* classes.
- "--measure" is a line length in ch (frontend/app/components/ui/measure.ts, Heading). Set it through the block's measure (its Sanity "Max width" field or the component's default for that breakpoint), not a fixed px width.`,
    tokens: `- Fluid tokens: in tokens/config.json set \`fluidOverrides["<token>"] = {"stops": {...}}\`; if "range" is given, set minViewport/maxViewport.
- Fixed tokens: merge the "fixed" values into tokens/overrides.json under the same "sizes"/"containers" → mode → token keys.
- Then run \`node frontend/scripts/build-tokens.mjs\` and check frontend/app/tokens.css changed as expected.`,
  },
})

// Route files for good-one-studio (tokens live at the repo root and in frontend/):
//   frontend/app/api/design-tools/tokens/route.ts
//   export const {GET} = createTokensHandler({
//     tokens: 'frontend/tokens.json',
//     fluid: 'frontend/tokens.fluid.json',
//     config: 'tokens/config.json',
//   })
