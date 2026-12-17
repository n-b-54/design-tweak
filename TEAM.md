# design-tweak for the team

Reviewers leave design feedback on the live staging site. Each Send lands in the repo as a
markdown file, and a developer's coding agent turns it into code changes.

## Reviewers (designers, clients, PMs)

1. Open the staging site. The design bar is at the bottom right.
2. **Comment**: click any element and write what should change.
   **Tweak** opens two panels. Tweaks: click an element and pick a different spacing, type or
   layout token. Tokens: change a token's value (it updates everywhere it is used).
3. Use the breakpoint icons at the top to check and change Mobile, Tablet and Desktop separately.
4. Press **Send**. The first time, enter the review password you were given.

No GitHub account is needed. Copy prompt and Download md are there if Send isn't set up.

## Developers: set up a project (once)

1. Install and wire it in (run in the Next.js app folder):

   ```bash
   npm i -D git+https://github.com/n-b-54/design-tweak.git#ui-v2
   npx design-tweak init
   ```

   You need read access to `n-b-54/design-tweak` and git signed in to GitHub
   (`gh auth setup-git` does this).

2. Run the dev server and open the bar. Breakpoints are read from your CSS `@media` rules and
   named after your `tokens.json` modes; the browser console shows what was detected
   (`design-tweak: breakpoints`). Only if that's wrong, set `breakpoints` in
   `design-tools.config.ts`.

3. On the staging host, set these environment variables:

   | Variable | Value |
   | --- | --- |
   | `NEXT_PUBLIC_DESIGN_TOOLS` | `1`, so the bar shows. It is read at build time: redeploy after setting it. |
   | `COMMENTS_GITHUB_TOKEN` | a GitHub token that can write to the project repo (see below) |
   | `COMMENTS_GITHUB_REPO` | the project repo, as `owner/name` |
   | `COMMENTS_PASSCODE` | the review password you give reviewers |
   | `COMMENTS_GITHUB_BRANCH` | optional; default `comments` |

   Never set `NEXT_PUBLIC_DESIGN_TOOLS` on the production site.

4. The staging build has to install `design-tweak` too. While this repo is private, the host
   needs read access to it; if it can't get that, install from a packed copy committed to the
   project instead (`npm pack` here, then `npm i -D ./vendor/design-tweak-0.1.0.tgz` there).

### The GitHub token

1. GitHub → Settings → Developer settings → Personal access tokens → **Fine-grained tokens** →
   Generate new token.
2. Resource owner: the account or org that owns the project repo.
   Repository access: **Only select repositories** → the project repo.
3. Permissions → Repository permissions → **Contents: Read and write**. Nothing else.
4. Set an expiry and put a reminder in the calendar to renew it.
5. Paste it into `COMMENTS_GITHUB_TOKEN` on the staging host only. Never commit it.

Each Send is then committed to the `comments` branch (created on the first Send, marked
`[skip ci]`).

## Developers: each round of feedback

Ask your agent to **"do the comments"**. It follows `.comments/README.md`:

1. `npm run comments` pulls new batches from the `comments` branch into `.comments/inbox/`.
2. It makes the changes on a new `comments/<date>` branch.
3. It moves each finished file to `.comments/done/` in the same commit.

Review that branch like any other pull request.

## Limits

- The tools never edit code. Changes only reach the code through the agent.
- Tweak changes are inline-style previews in the reviewer's browser until the agent applies them.
