# design-tweak

Visual design tools for Next.js (App Router) sites, run on the live page in development or on a
staging site:

- **Tweak**: click any element and swap its spacing, type or layout for an existing token. The
  change shows live (inline styles only), and you can preview it at each breakpoint.
- **Tokens panel**: edit the token values themselves for each breakpoint, including fluid tokens.
- **Comments**: pin free-form comments to elements.

**Send** saves the batch as a markdown file in `.comments/inbox/`, written for a coding agent to
apply to the source. The tools never edit code themselves.

## Install into a project

```bash
npm i -D /path/to/design-tweak        # local for now (or: npm pack, then npm i -D the .tgz)
npx design-tweak init                 # run in the Next.js app folder, or: npx design-tweak init frontend
```

`init` does the following, and skips any file that already exists:

| File | What |
| --- | --- |
| `design-tools.config.ts` | breakpoints, class prefix, agent notes |
| `app/api/design-tools/route.ts` | inbox: `createInboxHandler()` |
| `app/api/design-tools/tokens/route.ts` | Tokens panel data: `createTokensHandler({...})` |
| `app/layout.tsx` | renders `<DesignTools config={...} />` in development |
| `.comments/{inbox,done}/`, `.comments/README.md` | the inbox and the agent's instructions |
| root `package.json` | `"comments": "design-tweak pull"` |

Then ask your agent to "do the comments".

## Config

```ts
import {defineConfig} from 'design-tweak/config'

export default defineConfig({
  breakpoints: [/* smallest first: {key, label, short, max, snap, base?, inherits?} */],
  classPrefix: 'go-',            // names elements by your component classes
  endpoint: '/api/design-tools', // inbox route
  tokensEndpoint: '/api/design-tools/tokens',
  tokenGroups: {space: 'Space'}, // Tokens panel group labels, in order
  agentNotes: {elements: '...', tokens: '...'}, // project rules added to the agent prompt
})
```

See `examples/good-one.config.ts` for a full setup.

## Sending from staging

Set these on the deployed site:

- `COMMENTS_GITHUB_TOKEN` and `COMMENTS_GITHUB_REPO` (`owner/name`): each Send is committed to `COMMENTS_GITHUB_BRANCH` (default `comments`).
- `COMMENTS_PASSCODE` (optional): a review password the tools ask for once.

Then `npm run comments` pulls the new batches into `.comments/inbox/`.

Render `<DesignTools />` on staging too, for example with
`process.env.NEXT_PUBLIC_DESIGN_TOOLS === '1'` in the layout.

## Develop

```bash
npm install
npm run dev          # tsup --watch
npm run type-check
```

To test in a real app, run `npm pack` here and `npm i -D ../design-tweak-<version>.tgz` there.
Alternatively, use `npm link`, but Turbopack may not follow symlinks outside the app root.
