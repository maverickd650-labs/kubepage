## Summary

<!-- What does this change do, and why? -->

## Checklist

- [ ] `mise run lint-fix`, `mise run typecheck` and `mise run test` pass locally
- [ ] If a field changed: `mise run generate` was run and the diff in `config/crds` is included
- [ ] If `chart/` changed: `mise run helm-lint` passes
- [ ] Commit messages follow [Conventional Commits](https://www.conventionalcommits.org/) (`feat:`, `fix:`, `chore:`, etc.), which release-please uses for the version and changelog
- [ ] Touches how Secrets are read or requests are sent (the [security-sensitive paths](https://github.com/maverickd650-labs/kubepage/blob/main/.github/CONTRIBUTING.md#security-sensitive-paths))? Called out below.

## Notes for reviewers

<!-- Anything that needs extra attention, e.g. security-sensitive paths, breaking changes (use `feat!:`/`fix!:`). -->
