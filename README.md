# tnwks-mealie-mcp

The Mealie server image of the household agent:
[mealie-mcp](https://github.com/daften/mealie-mcp) by daften, built from the
source of upstream release v1.1.0 at its commit, and served over MCP Streamable
HTTP with its 60 tools. It acts as one Mealie user, which is an admin.
tnwks-ops runs it for the household coordinator, behind a gateway route of its
own. The design is effort 0021 in tnwks-coe (Design Doc 4.1 and 4.3, ADR-093 and
ADR-094).

## The contract

- Image: `ghcr.io/it3e/tnwks-mealie-mcp:<version>`, public. A release tag
  pushes it; there is no `:latest` and no `:main`. tnwks-ops pins it by
  digest.
- HTTP on port 3000, on each address of the pod. MCP is at `/mcp`, without
  sessions, and `GET /health` answers probes.
- `MEALIE_URL`: the address of Mealie. The server does not start without it.
- `MEALIE_API_TOKEN`: the API key of the Mealie user, from a Secret. With it,
  the server asks its callers for no login: each caller acts as that user. So
  only the gateway pods may reach the port (the network policy in tnwks-ops).
- `MCP_PRESET=full` is set in the image: the default of upstream is a part of
  the tools. Do not set `MCP_GROUPS` (the server refuses it next to a preset)
  or `MCP_READ_ONLY` (it takes the writes away).
- [`tools.json`](tools.json) has the names of the 60 tools, sorted. The image
  test fails when `tools/list` differs from it, so the dump and the tool
  filter in tnwks-ops can use it.
- uid 1000, and the root file system can be read-only: the server writes no
  file in this mode.

## The Mealie user

- It is an admin, for one reason: only an admin can delete a recipe of another
  user of the household. No tool calls the admin API of Mealie, but the token
  opens it to its holder.
- A user that is not an admin can do all the rest with the permission to
  organize: Mealie asks for it on each create, update, merge and delete of foods,
  units, categories, tags and recipe tools. Recipes, cookbooks, shopping lists
  and meal plans need no permission.
- No tool needs the permission to manage. It lets the holder of the token change
  the preferences of the group through the API of Mealie, the private setting
  included.

`bin/image-test` checks which permission each kind of item needs. That the
permission to manage opens the preferences comes from the source of Mealie
v3.33.0 only.

## Known limits

- Mealie lets a user that is not an admin delete only its own recipes. On a
  recipe of another user, `update_recipe` works and `delete_recipe` is
  refused. For an admin, `delete_recipe` works too.
- `search_recipes` never shows a `last_made` date: Mealie sends it with no
  recipe. `mark_recipe_made` does set the date.
- The private setting covers the explore routes, not the media route: Mealie
  gives the image of a recipe without a login to a visitor who knows the ID of
  the recipe.

## What is in it

- The build stage fetches the upstream source by commit (`ADD` of the git
  repository at `UPSTREAM_COMMIT`), runs `npm ci` from the upstream lock
  file with no install script, builds, and keeps the production packages only.
- The image adds no code to upstream and patches nothing.

## The pins and their updates

- `UPSTREAM_VERSION` and `UPSTREAM_COMMIT` in the `Dockerfile` name the
  release and its commit. A rule in `.github/renovate.json5` reads them, and
  Renovate opens one PR for a new release with the new tag and its commit. It
  waits 7 days and never merges by itself.
- Before such a PR merges, read the upstream changes between the two commits,
  above all the tools (`src/tools/`) and the auth code. A new or renamed tool
  fails the image test until `tools.json` has it, and tnwks-ops needs the same
  change.
- `mealie_image` in `bin/image-test` names the Mealie of the test. Keep it at
  the version that tnwks-ops runs. Renovate proposes a new one and never merges
  it by itself.
- The Node base image, the dev tools and the workflows follow the presets of
  iT3E/github-workflows.

## Tests

- `npm test`: the pins, the settings of the image and the form of
  `tools.json`.
- `bin/image-test <image ref>`: starts Mealie and the image on a Docker network
  without a way out, makes a user that is not an admin, and calls each of the 60
  tools, with create, read, update and delete in each group. It checks the
  permissions above, and that the same user, once an admin, deletes the recipe
  of another user. With a private group and household, it checks that a recipe
  and a cookbook set public through the tools get 404 on the explore routes
  without a login, and that the same routes answer 200 when both are public. It
  needs Docker only. CI runs it on each build before a push.

## Workflow

This repo follows the app-repo standard in
[iT3E/app-repo-template](https://github.com/iT3E/app-repo-template), with
CI from [iT3E/github-workflows](https://github.com/iT3E/github-workflows);
`AGENTS.md` has the short version.

- Changes go through PRs, never straight to `main`. Merge only when every
  check is green (`gh-merge-safe.sh <pr> iT3E/tnwks-mealie-mcp`).
- `task precommit:init` installs the hooks: betterleaks, the privacy
  denylist (staged files, git identity, commit message) and prettier (after `npm ci`).
- Each PR adds a Changie fragment (`changie new`) or carries the
  `skip-changelog` label. Merging fragments cuts a release (`vX.Y.Z` tag,
  GitHub Release, image `:X.Y.Z`).
- Renovate keeps dependencies current. Patch, digest and non-0.x minor
  updates merge themselves once CI is green; majors wait for review on the
  Renovate Dashboard issue. Template releases arrive as their own
  `renovate/template` PRs.
