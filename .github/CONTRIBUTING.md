# Contributing

Issues and pull requests are welcome. This is a small, single-maintainer project, so please open an issue before
starting on anything non-trivial, so we can agree on the approach first.

## Setup

[mise](https://mise.jdx.dev/) pins the tools (Node, Helm, Kind and so on). CI installs the same versions and runs the
same tasks, so **local == CI**.

```sh
mise install
mise run test
```

`mise tasks` lists the tasks, which are in [.mise/config.toml](../.mise/config.toml).

## Making a change

1. After changing a field in `src/crds` or a widget's `options`: `mise run generate`, and commit the result in
   `config/crds`. A new app widget is one file in `src/server/widgets/apps`, and a line in `index.ts` there.
2. After editing any code: `mise run lint-fix`, `mise run typecheck` and `mise run test`.
3. After editing `chart/`: `mise run helm-lint`.
4. `mise run test-e2e` installs the image and chart in a Kind cluster that it creates and deletes. It needs Docker.

[CLAUDE.md](../CLAUDE.md) has the rules that the design follows. One matters in particular: kubepage looks like
[Homepage](https://gethomepage.dev), which is GPL-3.0, so don't copy its source or styles.

## Security-sensitive paths

Don't weaken the checks in these files:

- `src/server/secrets.ts` reads the keys of other apps.
- `src/server/widgets/request.ts` sends them.
- `src/server/widgets/apps/truenas.ts` sends one too, over a WebSocket of its own that `request.ts` does not cover.
- `src/server/suggestions.ts` sends a request with whatever a visitor types.

Report a vulnerability as [SECURITY.md](SECURITY.md) says, not in a public issue.

## Commit messages and pull requests

Commit messages follow [Conventional Commits](https://www.conventionalcommits.org/) (`feat:`, `fix:`, `chore:`,
`docs:`, with `!` for breaking changes). [release-please](https://github.com/googleapis/release-please) uses them to
choose the next version and write `CHANGELOG.md`, so this isn't just a style preference.

**Never write a bare `owner/repo#123` reference** to another repository in a commit message, pull request or comment.
GitHub links it and notifies that repository. Use the full URL instead.

## Code of Conduct

This project follows the [Contributor Covenant](https://github.com/maverickd650-labs/.github/blob/main/.github/CODE_OF_CONDUCT.md).
