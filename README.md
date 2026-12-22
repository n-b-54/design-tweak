# design-tweak

```bash
npm i -D design-tweak
npx design-tweak init
```

Run both in your Next.js app folder, then start the dev server: the tools are at the bottom right.

Visual design tools for Next.js (App Router) sites, run on the live page in development or on a
staging site:

- **Tweak**: click any element and swap its spacing, type or layout for an existing token. The
  change shows live (inline styles only), and you can preview it at each breakpoint.
- **Tokens panel**: edit the token values themselves for each breakpoint, including fluid tokens.
  The Tweak button opens it next to the Tweaks panel.
- **Comments**: pin free-form comments to elements.

**Send** saves the batch as a markdown file in `.comments/inbox/`, written for a coding agent to
apply to the source. The tools never edit code themselves.

Instructions for reviewers and developers, including staging setup: [TEAM.md](TEAM.md).

## Install into a project

Needs Next.js 15 or later (App Router) and React 19. If the app is in a subfolder, pass it:
`npx design-tweak init frontend`. To update later, run the `npm i` line again.
(The unreleased code on GitHub can be installed with `npm i -D n-b-54/design-tweak`.)

`init` does the following, and skips any file that already exists:

| File | What |
| --- | --- |
| `design-tools.config.ts` | class prefix, agent notes, optional breakpoints |
| `app/api/design-tools/route.ts` | inbox: `createInboxHandler()` |
| `app/api/design-tools/tokens/route.ts` | Tokens panel data: `createTokensHandler({tokens})`, importing `tokens.json` |
| `app/layout.tsx` | renders `<DesignTools config={...} />` in development, and when `NEXT_PUBLIC_DESIGN_TOOLS=1` |
| `.comments/{inbox,done}/`, `.comments/README.md` | the inbox and the agent's instructions |
| root `package.json` | `"comments": "design-tweak pull"` |

Then ask your agent to "do the comments".

## Config

```ts
import {defineConfig} from 'design-tweak/config'

export default defineConfig({
  breakpoints: [/* optional; smallest first: {key, label, short, max, snap, base?, inherits?} */],
  classPrefix: 'app-',           // names elements by your component classes
  endpoint: '/api/design-tools', // inbox route
  tokensEndpoint: '/api/design-tools/tokens',
  tokenGroups: {space: 'Space'}, // Tokens panel group labels, in order
  tweakTokens: {type: ['--text-']}, // Tweak panel: variable prefixes per control group (space, section, type, typeOther, container)
  agentNotes: {elements: '...', tokens: '...'}, // project rules added to the agent prompt
})
```

See [examples/full.config.ts](examples/full.config.ts) for a full setup.

Without `breakpoints`, they are detected in the browser: the widths come from the page's `@media`
rules (the most used ones), the names and count from the modes in `tokens.json`. Desktop-first
CSS (`max-width`) makes the widest the base breakpoint, mobile-first the narrowest. The result is
logged as `design-tweak: breakpoints`; copy it into the config if it needs fixing.

## Sending from staging

Set these on the deployed site:

- `NEXT_PUBLIC_DESIGN_TOOLS=1` (at build time) so the layout renders the tools.
- `COMMENTS_GITHUB_TOKEN`: each Send is committed to `COMMENTS_GITHUB_BRANCH` (default `comments`).
- `COMMENTS_PASSCODE` (required for Send): a review password the tools ask for once.
- `COMMENTS_GITHUB_REPO` (`owner/name`): only needed off Vercel / Netlify, which report the repo they deployed from.

Without the token and passcode, Send is hidden and Copy prompt / Download md still work.
`GET /api/design-tools` says what is missing.

Then `npm run comments` pulls the new batches into `.comments/inbox/`. The token how-to is in
[TEAM.md](TEAM.md).

## Develop

```bash
npm install
npm run dev          # tsup --watch
npm run type-check
```

To test in a real app, run `npm pack` here and `npm i -D ../design-tweak-<version>.tgz` there.
Alternatively, use `npm link`, but Turbopack may not follow symlinks outside the app root.
