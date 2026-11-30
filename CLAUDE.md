# review-md

Markdown → one self-contained styled HTML file (`@generativereality/review-md`, bin `review-md`).
See `README.md` and `skills/review-md/SKILL.md` — the SKILL is the design contract and the list of
traps; read it before changing behaviour.

## Versioning policy — READ THIS

**The renderer itself is the feature.** Rounding it out and fixing it are *bug fixes*:

- **Adding a missing capability** (a flag, a markdown construct, a print fix) or **fixing a
  shortcoming** → **patch** release (`0.x.Z+1`). These are *not* "new features" — they're
  completing the tool.
- **A genuinely new feature beyond that** → minor (`0.Y+1.0`). Rare. Flag it and confirm first.
- Major → reserved for 1.0 / breaking changes.

## Publishing — ONLY on explicit user go-ahead

**Never `npm publish` (or bump versions to publish) on your own initiative.** Default loop:

1. Make the change in `src/`.
2. `npm run check` (typecheck + tests + build), then render a real doc with
   **`node dist/index.js <doc.md>`** and **open it in `browser-automation`**. A ✓ is not a look —
   see the SKILL's ⭐ rule.
3. `git commit` locally.
4. **Tell the user what's staged & unpublished. Wait for an explicit "publish".**

When the user says publish — **publishing is CI's job; never `npm publish` by hand.**
`.github/workflows/release.yml` publishes via npm OIDC trusted publishing on a `v*` tag, gated
on the `release` environment. Every version since 0.1.1 went out that way, with provenance.

1. Check `../plugins` is on `main`, then pull it: `git -C ../plugins branch --show-current` must
   print `main`, then `git -C ../plugins pull --ff-only`. `sync-plugin` does not pull, and a clone
   one release behind diverges the moment it syncs. It also commits and pushes to **whatever
   branch is checked out**. On 2026-11-30 that was another session's `exercise-log` branch, with
   `main` in a separate worktree, so the v0.1.8 sync shipped nothing until it was cherry-picked to
   `main`. If it isn't `main`, find main with `git -C ../plugins worktree list` and sync from
   there; don't switch branches under someone else's work.
2. Bump the version in **both** `package.json` and `.claude-plugin/plugin.json` (keep in sync).
3. `npm run check`, then `git commit && git push` — **main before the tag**.
4. `git tag -a v<version> && git push origin v<version>`. The workflow verifies the tag matches
   `package.json`.
5. **Approve the run** in the Actions UI. A queued run sits at `waiting` and publishes nothing.
6. `npm run sync-plugin` — syncs `plugin.json` + the whole `skills/review-md/` directory (SKILL.md
   and `references/`) to `../plugins`, commits, pushes.

⚠️ **A local `npm publish` fails with `E404 Not Found - PUT …`** even though `npm whoami`
succeeds. That is an auth refusal reported as "not found", not a missing package — the local token
cannot publish this package. Hit 2026-10-06 following an older version of this section.

⚠️ **The registry lags a green run.** The log shows `+ @generativereality/review-md@<v>` and npm
can still 404 the version for a few minutes. A green run plus a 404 means wait.

## Git identity

Commits go as **`Motin <motin@motin.eu>`**. Set `user.name`/`user.email` **locally** — the
global git config may well be a different identity. Same for `gh`: `gh auth switch --user motin`
before any `gh` call against `generativereality/*`.

## ⛔ Before any push: `npm run leakcheck`

`npm run check` runs it; `.githooks/pre-push` runs it again — **enable once per clone**:
`git config core.hooksPath .githooks`. On the author's machine a *global* hook covers every repo.

**Why it exists.** This project's predecessor repo had to be **deleted and recreated** because its
first push put 256 internal registry URLs into a public repo through `package-lock.json`. The prose
had been reviewed; the generated file had not. Force-pushing did not help — GitHub keeps serving
orphaned commits by SHA. Two sibling repos leaked the same way through `bun.lock`.

- `.npmrc` pins the **public** registry, so a lockfile cannot record a private mirror. If your
  default registry is an internal mirror, `npm install` here will fail rather than leak — that is
  intended. Install with `npm install --registry=<your-mirror>`, then `npm run leakcheck -- --fix`
  (rewrites `resolved`; the `integrity` values are content hashes and stay valid), then confirm
  `git diff package-lock.json` is empty.
- Rule 1 is an **allowlist** — every resolution URL in any lockfile must be a known-public host —
  so it catches mirrors nobody has thought of, and the script embeds no sensitive strings.
- Rule 2 is a **denylist** read from `~/.config/leakcheck/denylist.txt`, deliberately **outside**
  the repo. It has a `warn:` tier for things legitimate in a public bio but wrong in a config.

⇒ **Scan the artifact, not the intention.** Grepping the files you authored proves nothing about
the files a tool generated. Both misses here came from exactly that.

## Dev gotchas

- **`@types/markdown-it` is pinned to exactly `14.1.2`, and `moduleResolution` is `bundler`.**
  14.2.0 ships separate CJS and ESM type entries; `@types/markdown-it-footnote` pulls the CJS one
  in via `import = require`, and the two `MarkdownIt` types are structurally incompatible, so
  `md.use(footnote)` stops typechecking. Both halves of the workaround are load-bearing — don't
  "tidy" either without re-running `npm run typecheck`.
- **The shebang lives in `src/index.ts`**, not in a tsdown `banner`, so `tsx src/index.ts` and the
  built `dist/index.js` are executable the same way and there is only ever one of them.
- **Deps stay external, deliberately.** `mermaid` (3.5 MB) and the `@fontsource*` woff2 payloads
  are read off disk at runtime via `createRequire(import.meta.url)`. Bundling them into `dist`
  would be slower to install and no more self-contained — the *output* is what has to be
  self-contained, not the tool.
- The agent shell runs with `set -e -o pipefail` — a `grep` with no match aborts a chained script.
  Append `|| true` to verification greps in release sequences.
- Diagram tests skip without a Chromium in the Playwright cache. `npx playwright install chromium`
  covers them; `node node_modules/playwright-core/cli.js install chromium` works too.

## Key files

- `src/index.ts` — CLI: arg parsing, single-doc and pack paths, the one-launch diagram pre-pass.
- `src/theme.ts` — **the single source of visual truth.** Tokens, type scale, page shell, print
  rules, and `diagramTheme()`. A test asserts every diagram colour comes from a token; keep it.
- `src/render.ts` — markdown-it setup, masthead/standfirst/body split, TOC, link rewriting.
- `src/callouts.ts` — the glyph convention: leading → panel, inline/in-cell → badge.
- `src/mermaid.ts` — fences → inline SVG in one headless Chromium; per-diagram timeout.
- `src/git.ts` — repo root, origin remote → https base, revision. **Nothing here throws**; no repo
  is an ordinary outcome, and the renderer must still produce a document.
- `src/footnotes.ts` — the integrity check (duplicate / orphaned / undefined).
- `src/manifest.ts` — pack manifests and the generated `index.html` cover.
- `src/review-md.test.ts` — the whole suite (`npm test`).
- `skills/review-md/SKILL.md` — the Claude Code skill (synced to `generativereality/plugins`).
- `.claude-plugin/plugin.json` — manifest; version must match `package.json`.
