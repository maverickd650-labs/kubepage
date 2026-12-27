# Security Policy

## Supported Versions

Only the latest [release](https://github.com/maverickd650-labs/kubepage/releases) is supported. Please upgrade before
reporting an issue.

## Reporting a Vulnerability

Please report vulnerabilities privately, using
[GitHub's private vulnerability reporting](https://github.com/maverickd650-labs/kubepage/security/advisories/new).
Do not open a public issue.

You should receive a first response within a few days. If the issue is confirmed, we'll work with you on a fix and
agree when to publish it.

## Scope

This project is built with heavy AI assistance and has not had a third-party security review. Reports about these are
of particular interest:

- Keys and passwords from Secrets that reach the browser, the logs, a resource's status or the wrong app
- What a visitor of the page can make the server do
- The permissions that the chart gives

Known trade-offs, which the [README](../README.md) explains:

- kubepage has no login. Whoever can reach it sees the page.
- Whoever may create a Tile can have kubepage send any Secret it may read, and requests, to an address they choose. List
  only Secrets made for kubepage under `readableSecrets`, and set `TILE_NAMESPACES`.

## Supply Chain

Renovate keeps dependencies current, and GitHub Actions are pinned to commit SHAs. CodeQL and `npm audit` run on every
pull request and weekly. Releases are signed with cosign, and the image has an SBOM.
