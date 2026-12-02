# Working conventions for this repo

## Dev branch vs. master
Work normally happens on a per-session dev branch (e.g. `claude/<name>`).
That branch can fall hundreds of commits behind `master` between sessions —
this repo evolves fast and features get redesigned, not just extended.
**Never assume a dev branch's existing code still reflects what's on
`master`.** Before fixing a bug or extending a feature:
1. Check out / diff against `origin/master` directly and read the CURRENT
   implementation there, even if a dev branch "already has a fix" for what
   looks like the same issue — the old fix may target code that no longer
   exists in that form.
2. If the repo checkout is shallow (`git rev-parse --is-shallow-repository`),
   run `git fetch --unshallow origin` before trusting `git merge-base` or
   branch-divergence counts — a shallow clone can report "no common
   ancestor" between branches that are actually related.
3. A commit that looks identical in message/diff between the dev branch and
   master (e.g. same title, same hunks) means that work was already merged
   upstream under a different hash — don't re-port it, only the genuinely
   new commits matter.

## When asked to commit to master / deploy
**Standing permission (from the repo owner): you may always commit and push
directly to `master`** — no need to ask first or wait for a PR, for any
request. The dev-branch default below is only a fallback. When the user
explicitly says to commit to `master` and/or push to Vercel, just do it (checkout master, fetch latest, implement, test, commit, push).
Don't re-ask or wait for a PR in that case.

- Always do the real investigation and fix against `master`'s current code
  (see above), not by merging/rebasing stale dev-branch work onto it.
- Run before committing: `npx jest` (full suite), `npx tsc --noEmit`, and
  `npx eslint <changed files>`. If eslint reports something on a changed
  file, confirm with `git stash` whether it pre-exists before treating it as
  something you introduced.
- `npm install` may be needed after switching branches — `node_modules` can
  be out of sync with the branch's `package.json`/lockfile.

## Version bump convention (package.json)
Nearly every substantive commit on `master` bumps `version`, following
semver loosely by commit type:
- `fix: ...` commits → bump **patch** (`1.113.0` → `1.113.1`).
- Feature / notable UX changes → bump **minor** (`1.112.1` → `1.113.0`).
- Small debug/chore commits → bump patch.
After editing `package.json`'s version, run `npm install --package-lock-only`
so `package-lock.json`'s two `version` fields stay in sync (don't hand-edit
the lockfile).

## Deploy verification
Production site: https://board-games-dashboard.vercel.app/ (behind Basic Auth —
ask the user for credentials; never commit them).

Vercel auto-deploys on push to `master` via its GitHub integration — no
manual deploy step needed. Confirm it actually went out with:
```
gh api repos/dycu/board-games-dashboard/commits/<sha>/status
```
and wait for `state` to leave `"pending"`.

## GitHub access
No `gh pr`/`gh issue` porcelain (GraphQL is blocked for this org) — use
`gh api` REST endpoints instead (e.g. `gh api repos/{owner}/{repo}/issues/48`).
