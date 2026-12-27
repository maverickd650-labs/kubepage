# Changelog

## [0.2.0](https://github.com/maverickd650-labs/kubepage/compare/v0.1.3...v0.2.0) (2026-12-27)


### ⚠ BREAKING CHANGES

* a Tile that monitors an https address with a self-signed certificate needs monitor.insecureSkipVerify: true.

### Features

* check the TLS certificate of a monitored address ([6c083e4](https://github.com/maverickd650-labs/kubepage/commit/6c083e4139a2ca3151870774e24a244c5f4b8296))


### Bug Fixes

* check the names and keys of Secrets when a Tile is created ([f02cda1](https://github.com/maverickd650-labs/kubepage/commit/f02cda19b6902a9e362f5c45f5d4913c6634a7f2))
* keep an app's answer from exhausting memory or reaching the log ([e60d224](https://github.com/maverickd650-labs/kubepage/commit/e60d2249c78e23057adbee343cada5507082fcf1))
* limit what a misbehaving app can do to memory and the log ([5d95146](https://github.com/maverickd650-labs/kubepage/commit/5d951469975511cb4c42dec2753d01353fa7149e))


### Styles

* format the code with Biome ([853b4d8](https://github.com/maverickd650-labs/kubepage/commit/853b4d8bb7356de0b5effb1d2a9e8bc9ec2599f0))


### Tests

* match the whole host of the Cloudflare address ([6bae6a5](https://github.com/maverickd650-labs/kubepage/commit/6bae6a5820da5b5f8f81e765f32f50da777352f8))


### Continuous Integration

* pin the tools with mise and add lint, audit and dependency review ([2db6414](https://github.com/maverickd650-labs/kubepage/commit/2db6414229c876c98c3e05f13c9fc37c3d75eae3))


### Miscellaneous Chores

* add the MIT licence, release-please and Codecov ([5fb92a7](https://github.com/maverickd650-labs/kubepage/commit/5fb92a77d38b3b5057c029ea6bab027e9e6dae6e))
* don't run install scripts of dependencies, and pin the MCP server ([647758a](https://github.com/maverickd650-labs/kubepage/commit/647758a21c2cc7fd6610b7097fcbe953438a7882))
* follow Biome's recommended setup ([8fd3065](https://github.com/maverickd650-labs/kubepage/commit/8fd306501549e6318bb59307dbdebc40d0c9bc82))
* follow Biome's recommended setup, and check monitors' certificates ([c8f4564](https://github.com/maverickd650-labs/kubepage/commit/c8f456410cd8c430843770382cc04b809f21b14d))
* leave the reformatting out of git blame ([502cd23](https://github.com/maverickd650-labs/kubepage/commit/502cd23a773aba387123f01d8e3c314e1ba2c5ae))
* match the repository standards of rss2discord ([9670402](https://github.com/maverickd650-labs/kubepage/commit/96704024095fcd7edf32e3a59ec41867c2c52231))
* match the repository standards of rss2discord ([403f9a6](https://github.com/maverickd650-labs/kubepage/commit/403f9a6914f7a925e26b393bb5597fe0763c5605))
