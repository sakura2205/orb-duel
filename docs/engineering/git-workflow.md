# Engineering Git Workflow & Ownership Contract

> The canonical repository is `sakura2205/orb-duel` (`origin` in a direct clone).

## 1. Repository & Remote Policy

1. Push topic branches to `origin` when you have write access to `sakura2205/orb-duel`. Fork contributors push topic branches to their own fork.
2. Open pull requests against `main` in the canonical repository.
3. Pass `--repo sakura2205/orb-duel` to `gh` commands that target the canonical repository.

---

## 2. Branch Topology & Milestone Tags

```text
main (protected release branch)
 ├── tag: v0.1.0-baseline (immutable baseline at commit 7ce5330)
 ├── refactor/phase1-foundation (historical Phase 1 & 2 integration branch)
 │    ├── chore/engineering-bootstrap   (Stage 2.0: hygiene, gates, CI, finalized docs)
 │    ├── refactor/p2-0-contracts       (Stage 2.0/2.1: src/config & src/protocol contracts)
 │    ├── refactor/p2-1-engine          (Stage 2.1: deterministic src/engine & 25 role plugins)
 │    ├── refactor/p2-1-client          (Stage 2.1: CSS system, 8-layer renderer, client roles/UI)
 │    └── refactor/p2-2-integration     (Stage 2.2: wire src/main.js, remove legacy dirs, full QA)
 ├── tag: v0.2.0-foundation (Stage 2 integration and full 4-layer verification)
 ├── tag: v0.2.1 (combat VFX, audio, UI, and scenario parity)
 └── tag: v2.0.0 (refactored architecture release)
```

### Branch Rules

- Create topic branches (`chore/*`, `refactor/*`, `feat/*`, `fix/*`) from `main` and use separate worktrees for parallel work.
- Update `main` only through reviewed PRs that have passed all CI checks.
- Keep `v0.1.0-baseline` pinned to `7ce5330` for statistical equivalence benchmarking and visual regression comparison.
- Follow section 6 for every release.

---

## 3. Commit Conventions

All commits MUST follow **Conventional Commits**:

```text
<type>(<scope>): <imperative summary>
```

- Allowed `<type>`: `feat`, `fix`, `refactor`, `docs`, `test`, `chore`, `ci`
- Recommended `<scope>`: `repo`, `github`, `phase1`, `config`, `protocol`, `engine`, `client`, `roles`, `render`, `ui`, `tests`
- Keep commits **atomic and single-concern** (e.g., separate repo gates/tests, CI workflow, and documentation commits).

---

## 4. Mandatory Quality Gates

Before pushing any branch or requesting PR merge:

1. **Local Verification (`npm run verify`)**:
   - `npm run check:syntax`: validates every `.js` / `.mjs` under `src/`, `tests/`, `tools/` with `node --check`.
   - `npm run check:deps`: enforces all layered import boundaries, zero browser globals in `config`/`protocol`/`engine`, and zero `Math.random(` in `engine`.
   - `npm test`: runs the complete native `node --test` suite (baseline gameplay/UI tests + `serve.test.js` + `check-deps.test.js` + new Stage 2 unit/counterplay tests).
2. **GitHub Actions CI (`.github/workflows/ci.yml`)**:
   - Runs `npm run verify` on `ubuntu-latest` across Node `20` and `22`, for every pull request and every push to `main`.
   - PRs into `main` MUST have green CI checks across the full matrix before merge.
3. **Zero External Dependencies**:
   - `package.json` MUST NOT introduce `dependencies` or `devDependencies` without explicit owner approval.

---

## 5. Parallel Stage 2.1 Zero-Conflict Ownership Matrix

To allow **Engine** (`便宜开发`) and **Client** (`前端`) workers to execute in parallel child worktrees without merge conflicts:

| Path / Scope | Owner | Rules |
| --- | --- | --- |
| `src/config/**`, `src/protocol/**` | Shared Contract (landed first in `refactor/p2-0-contracts`) | Frozen before parallel Stage 2.1 split; changes require coordinator approval |
| `src/engine/**`, `tests/engine/**` | Engine (`便宜开发`) | Exclusive ownership of simulation, RNG, rules, pipeline, 25 engine role plugins, scenarios, and engine tests |
| `src/client/**`, `styles/**`, `tests/client/**` | Client (`前端`) | Exclusive ownership of design tokens/CSS, `palette.js`, 8-layer renderer, VFX/audio/feedback, 25 client role art modules, UI, and client tests |
| `index.html`, `src/main.js`, legacy `src/{core,skills,render,ui,effects}/**` | Integration (`refactor/p2-2-integration`) | Untouched during Stage 2.0 and parallel Stage 2.1; wired and cleaned up strictly during Stage 2.2 integration |
| `.editorconfig`, `.gitattributes`, `.gitignore`, `tools/**`, `.github/**`, `docs/**` | Engineering Infrastructure / Coordinator | Maintained via dedicated `chore/*` or `docs/*` PRs |

---

## 6. Versioning & Releases

Each release raises the last digit of the version by one (`2.1.0` → `2.1.1`).

1. Raise `version` in `package.json` on the release branch, run `npm run verify`, and merge the PR into `main`.
2. Create an **annotated** tag on the merge commit. Its first line becomes the release title and the rest becomes the release notes:

   ```sh
   git tag -a v2.1.1 --cleanup=verbatim -F notes.md
   git push origin v2.1.1
   ```

3. `.github/workflows/release.yml` runs the full gate and publishes the GitHub Release. It refuses a lightweight tag, a tag that differs from `package.json`, and a tag that is not on `main`.

GitHub Pages deploys `main` on every push, so merge only when CI is green.
