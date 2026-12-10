# design-tweak

Package + CLI that adds the Tweak, Tokens and Comment overlays to a Next.js App Router project.
Extracted from good-one-studio (2026-12-10); `examples/good-one.config.ts` reproduces that setup.

## Layout

- `src/config.ts`: all project-specific settings (breakpoints, class prefix, endpoints, agent notes). The components read it through `config()`, `MODES` and `SNAP_WIDTH`. `configure()` mutates those in place, and `<DesignTools>` calls it on render.
- `src/components/`: `TweakOverlay` (+ `TweakViewport` breakpoint bar/preview frame, `TokenPanel`) and `CommentOverlay`. Keep the tool's own ids, classes and storage keys under the `dt-` prefix.
- `src/DesignTools.tsx` / `src/index.ts`: client entry (`design-tweak`). tsup adds `'use client'`.
- `src/define.ts`: `design-tweak/config`. Server-safe, so never import client code here.
- `src/server/`: `design-tweak/server`, which has `createInboxHandler` and `createTokensHandler` for Next route files.
- `bin/design-tweak.mjs`: CLI (`init`, `pull`). Plain Node with no dependencies.

## Rules

- Nothing project-specific in the components: add a config field instead.
- Config must stay plain serialisable data (it is passed from a server layout to a client component).
- Check with `npm run type-check && npm run build`, then `npm pack` and try `init` + `next build` in a scratch Next app.
- Not published or pushed anywhere yet: local only.
