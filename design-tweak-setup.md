# design-tweak — Installation, Setup & Workflow Reference

## 1. What It Is
`design-tweak` is a Next.js App Router package and CLI (`npm i -D design-tweak`, public repo `n-b-54/design-tweak`, MIT licence) that adds three visual design overlays to a live site in development or on a staging deployment:

- **Comment:** pin free-form comments to elements, scoped to the current breakpoint or all breakpoints.
- **Tweak:** click an element and preview spacing, typography, or layout changes using existing CSS tokens (inline styles only).
- **Tokens:** edit fixed and fluid design token values per breakpoint (opened alongside Tweak).

The tools **never edit source code directly**. They output a structured Markdown prompt (element, selector, breakpoint, tags, raw JSON data) for a coding agent to apply.

---

## 2. Requirements
- **Framework:** Next.js `>=15` using the **App Router** (`app/` or `src/app/`). Pages Router is not supported.
- **React:** `>=19` (peer dependency).
- **Node / package manager:** npm (or pnpm/yarn/bun).
- **Git:** required for staging Send/pull workflow (and for `init` to locate the repo root).

---

## 3. Local Installation (2 Commands)
Run in the Next.js app directory:

```bash
npm i -D design-tweak
npx design-tweak init
```

If the Next.js app lives in a subfolder (e.g. `frontend/`), pass it:
```bash
npx design-tweak init frontend
```

### What `init` creates/updates (skips existing files)
1. `design-tools.config.ts` — optional config (`classPrefix`, `breakpoints`, `tokenGroups`, `agentNotes`).
2. `app/api/design-tools/route.ts` — inbox API route (`createInboxHandler()`).
3. `app/api/design-tools/tokens/route.ts` — Tokens panel API route (`createTokensHandler({tokens})`), importing `tokens.json` if found so it bundles into staging builds.
4. `app/layout.tsx` — renders `<DesignTools config={designTools} />` gated by:
   ```tsx
   {(process.env.NODE_ENV !== 'production' || process.env.NEXT_PUBLIC_DESIGN_TOOLS === '1') && (
     <DesignTools config={designTools} />
   )}
   ```
5. `.comments/inbox/`, `.comments/done/`, and `.comments/README.md` — inbox folders and instructions for coding agents.
6. Root `package.json` — adds `"comments": "design-tweak pull"`.

### Local development behaviour
- Run `npm run dev` (do **not** use `npm run start` for local testing, as `NODE_ENV=production` disables local file writes).
- The launcher (`Comment · Tweak`) appears at the bottom right.
- Pressing **Send** writes a timestamped Markdown file directly to `.comments/inbox/<timestamp>.md`. No GitHub token or password is needed locally.

---

## 4. Configuration (`design-tools.config.ts`)
All fields are optional and must be plain serialisable data (passed from server layout to client component):

```ts
import {defineConfig} from 'design-tweak/config'

export default defineConfig({
  // Optional: auto-detected from page @media rules + tokens.json modes if omitted
  breakpoints: [
    {key: 'Mobile', label: 'Mobile', short: 'M', max: 767, snap: 390},
    {key: 'Tablet', label: 'Tablet', short: 'T', max: 1279, snap: 834},
    {key: 'Desktop', label: 'Desktop', short: 'D', max: null, snap: 1440, base: true},
  ],
  classPrefix: 'app-',            // used to name elements by component class; '' = any class
  endpoint: '/api/design-tools',
  tokensEndpoint: '/api/design-tools/tokens',
  tokenGroups: {space: 'Space', type: 'Type'},
  agentNotes: {
    elements: '- CSS lives in app/globals.css.',
    tokens: '- Edit tokens.json and run `npm run tokens`.',
  },
})
```

---

## 5. Staging Setup (Optional — for Remote Reviewers)
Without staging env vars, the overlay still works if `NEXT_PUBLIC_DESIGN_TOOLS=1` is set at build time, using **Copy prompt** and **Download md**.

To enable **Send** from a deployed staging site (Netlify, Vercel, etc.), run the guided CLI helper (available in `ui-v2` / upcoming `0.1.1`) or configure manually:

```bash
npx design-tweak staging
```

### Step A: Create a GitHub Fine-Grained Personal Access Token
1. GitHub → **Settings** → **Developer settings** → **Personal access tokens** → **Fine-grained tokens** → **Generate new token**.
2. **Resource owner:** account/org that owns the target project repo.
3. **Repository access:** select **Only select repositories** → pick the target project repo.
   - *Important:* Do **not** choose "Public repositories" — GitHub makes that read-only and hides write permissions.
4. **Permissions → Repository permissions:** set **Contents** to **Read and write** (`Metadata: Read-only` is added automatically and cannot be changed).
5. Generate and copy the token (never commit it to git).

### Step B: Set Environment Variables on the Staging Host
| Variable | Required | Notes |
| --- | --- | --- |
| `NEXT_PUBLIC_DESIGN_TOOLS` | Yes | Set to `1`. Read at **build time** — must redeploy after setting. **Never set on production.** |
| `COMMENTS_GITHUB_TOKEN` | For Send | The fine-grained GitHub token above. Keep server-only. |
| `COMMENTS_GITHUB_REPO` | For Send | Target repo as `owner/name` (e.g. `n-b-54/my-site`). |
| `COMMENTS_PASSCODE` | Recommended | Review password prompted once in the browser. Prevents unauthorised commits to the repo. |
| `COMMENTS_GITHUB_BRANCH` | Optional | Target branch for batches; defaults to `comments`. |

### Step C: Redeploy Staging
- If linked to GitHub (Netlify/Vercel), push a commit or trigger a deploy in the dashboard.
- If deployed via CLI (e.g. Netlify CLI without Git link), redeploy with `npx netlify-cli deploy --build --prod`.

### How Send Mode Resolves (`src/server/inbox.ts`)
- `COMMENTS_GITHUB_TOKEN` + `COMMENTS_GITHUB_REPO` set → `mode: 'github'` (commits `.comments/inbox/<stamp>.md` to `COMMENTS_GITHUB_BRANCH` with `[skip ci]`; creates the branch from the default branch on first Send).
- Otherwise, if `NODE_ENV !== 'production'` → `mode: 'local'` (writes directly to disk).
- Otherwise → `mode: 'off'` (Send returns `403`; in `ui-v2` / `0.1.1+`, the UI checks `GET /api/design-tools` and hides Send, making **Copy prompt** the primary button).

---

## 6. End-to-End Workflow

### Reviewer (Designer / Client / PM)
1. Open the local dev server or staging URL.
2. Click **Comment** or **Tweak** in the bottom-right launcher.
3. Switch breakpoints in the top bar (or drag the preview frame's right edge to resize freely).
4. Add comments (`Enter` saves, `Shift+Enter` for newline) and/or tweak spacing, type, and tokens.
5. Click **Send** (entering the review passcode once on staging) — or use **Copy prompt** / **Download md** if Send isn't configured.

### Developer + Coding Agent
1. Tell the coding agent: **"do the comments"** (the agent reads `.comments/README.md`).
2. The agent runs `npm run comments` (`design-tweak pull`), which fetches `origin/comments` and copies any new `.md` files into `.comments/inbox/`.
3. The agent creates a new branch (`comments/<date>`), applies the requested code/CSS/token changes (checking the recorded commit SHA if code has moved), and moves each completed file from `.comments/inbox/` to `.comments/done/` in the same commit.
4. Developer reviews and merges the branch like any normal PR.

---

## 7. Common Pitfalls & Troubleshooting
- **GitHub `404` on Send:** GitHub returns `404` for private repos when the token lacks access. Verify the fine-grained PAT uses **Only select repositories** (including the target repo), has **Contents: Read and write**, and `COMMENTS_GITHUB_REPO` has no typos or trailing spaces.
- **`Sending is not set up on this site`:** `COMMENTS_GITHUB_TOKEN` or `COMMENTS_GITHUB_REPO` is missing on staging (or `npm run start` is being used locally instead of `npm run dev`).
- **Tools not visible on staging:** `NEXT_PUBLIC_DESIGN_TOOLS=1` is inlined at build time — the site must be rebuilt/redeployed after adding it.
- **No "Trigger deploy" button in Netlify:** The site was deployed via CLI rather than linked to a Git repository. Either redeploy via CLI or link the repo in Netlify's Build & deploy settings.
