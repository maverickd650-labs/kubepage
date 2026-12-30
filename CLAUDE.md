# kubepage

Tasks are in `.mise/config.toml`, and CI runs the same ones: `mise run lint-fix`, `typecheck`, `test`, `build`,
`helm-lint` and `test-e2e` (needs Docker). Run the first three after changing code. `lint-fix` also formats it.

- Fields are declared with TypeBox in `src/crds`, and those of each app widget in its file in `src/server/widgets/apps`.
  `config/crds/*.yaml` is generated from them with `mise run generate`; never edit it by hand.
- The design follows Homepage (gethomepage.dev), which is GPL-3.0. Match it from screenshots of the
  running app. Do not copy its source or styles.
- Keep to two resource kinds. Give every field a type, limit or enum so the API server can validate it.
- No state on disk or in memory that another replica would not also have.
- `mise run test` downloads a Kubernetes API server for the cluster tests and Chromium for the browser tests, which open
  the page in `dist/`. Plain `npm test` skips those without them, and does not build the page again.
- Run one test file with `npm test -- test/page.test.tsx`, and add `-t "<name>"` for one test.
- If a cloud session has no `mise`, `.claude/hooks/session-start.sh` did not run. Run it with `CLAUDE_CODE_REMOTE=true
  CLAUDE_ENV_FILE=/tmp/kubepage.env` set, then `. /tmp/kubepage.env` in each new shell.
- Commit messages follow Conventional Commits (`feat:`, `fix:`, `chore:`). release-please makes the version and
  `CHANGELOG.md` from them; never edit those by hand.
- `release.yml` must keep running from a `v*` tag. `home-operations` checks the chart's signature against that file and
  tag, so a renamed file or another trigger makes it refuse new releases.
