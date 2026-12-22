# AGENTS.md

How to work in this repo. It follows the app-repo standard in
[iT3E/app-repo-template](https://github.com/iT3E/app-repo-template), which
manages most of the repo setup (`.copier-answers.yml` lists the release);
tnwks-ops is the reference for anything not covered there.

## What this is

The Mealie server image of the household agent: mealie-mcp by daften, built
from the source of one upstream release at its commit, and served over
Streamable HTTP. CI builds the image `ghcr.io/it3e/tnwks-mealie-mcp`, which is
public. tnwks-ops runs it for the household coordinator, behind a gateway route
of its own. `README.md` has the contract. The design is effort 0021 in
tnwks-coe (Design Doc 4.1 and 4.3, ADR-093 and ADR-094).

- **No code of our own goes in the image.** The Dockerfile builds the
  upstream source as it is. We do not patch or fork upstream.
- **The upstream release** is pinned by tag and commit in the Dockerfile
  (`UPSTREAM_VERSION`, `UPSTREAM_COMMIT`). Renovate proposes a new release
  and waits for a review: read the upstream changes as `README.md` ("The pins
  and their updates") says before it merges.
- **`tools.json`** names the 60 tools of the image, sorted. tnwks-ops uses the
  list, so a change here needs the same change there.
- **A tool that fails against the pinned Mealie** stays a red check. Do not skip
  it or take it off the list: report it, and the owner decides.
- **Nothing of the family goes in the image or the repo:** no token, no address,
  no name. tnwks-ops sets the address and the API key at run time.
- **The tests:** `npm test` (the pins, the settings and the tool list) and
  `bin/image-test` (Docker only: a real Mealie, a user that is not an admin,
  each tool, the permissions, the privacy, and the delete of an admin). Its users and tokens are made in
  the run and end with it.

## Change workflow

- Every change goes through a PR, squash-merged. Never push to `main`.
  GitHub Free has no rulesets on private repos, so nothing enforces this
  except you: merge with `gh-merge-safe.sh <pr> iT3E/<this repo>`, which
  refuses unless every check passed. Renovate merges its own PRs only when
  every check is green (`ignoreTests: false`).
- Install the hooks once per clone: `task precommit:init`.
- Add a Changie fragment (`changie new`, under `.changes/unreleased/`) or
  label the PR `skip-changelog` (docs, CI-only, chores). Merging fragments
  cuts a release: `release.yaml` tags `vX.Y.Z` and builds `:X.Y.Z`. Kinds:
  Fixed/Security are a patch, Added/Changed/Deprecated/Removed a minor,
  Breaking a major.
- Renovate PRs carry no fragment. A merged one that changed what goes into
  the image (dependencies, the Dockerfile) releases a patch by itself
  (`auto-fragment`, "Dependency updates"); template and CI-only updates
  release nothing. A PR by a person always brings its own fragment.
- Image tags: only a release tag pushes, as `:<version>` and
  `:sha-<short>`; `main` builds without pushing. tnwks-ops pins
  `:<version>@sha256`, so a release reaches the cluster only when a
  tnwks-ops PR moves that pin.
- Checks: `build.yaml` (npm ci, prettier --check, `npm test`, `npm run build`, the Docker build and its tests), `privacy`, `betterleaks`, `changelog`,
  `actionlint` (workflow changes only), and the labeler. Locally: `task test` (run `npm ci` first; the hooks use the
  repo's own prettier).
- The workflows are thin callers of the reusable workflows in
  iT3E/github-workflows, pinned by the template, and the files listed in
  app-repo-template's README are managed by Copier. Change them there; a
  template release reaches this repo as a
  `copier update` PR (Renovate, label `renovate/template`, merged by
  Renovate when green, or `task template:update`). A local edit to a managed file survives
  updates, but keep those rare.

## Privacy

The image is public, and the same rules as tnwks-ops apply here: no family
names (first names, nicknames, surname), personal email addresses, schools,
ages, addresses or anything else that says who is who. That covers files,
paths, commit messages, your git identity, PR and issue titles and bodies,
comments and reviews.

- `bin/privacy-check` checks the tnwks-ops denylist. CI reads it from the
  `PRIVACY_TERMS` secret (`task privacy:sync` refreshes it); locally it
  reads `$PRIVACY_TERMS` or a tnwks-ops checkout at `../tnwks-ops`.
- Before posting a PR body, comment or review, write it to a file, run
  `bin/privacy-check --text < file`, and post with `--body-file`.
- Exceptions (`.github/privacy-allow`, `privacy:allow` on a line) are the
  owner's call. Don't add one to get a PR through.
- Never put a credential in a file or doc. Secrets are SOPS Secrets in
  tnwks-ops and reach the service as env vars.

## Writing

Plain prose, short sentences. No emdashes in new prose (use a comma, colon
or parentheses). No AI attribution (a tool's co-author trailer, a "generated
with" line or a tool's link) in commits, PR titles or bodies, or comments:
`bin/privacy-check` fails them.
