# Changelog

## [0.4.0](https://github.com/maverickd650-labs/kubepage/compare/v0.3.0...v0.4.0) (2026-12-28)


### Features

* add a quick launch button and hover details on touchscreens ([db49167](https://github.com/maverickd650-labs/kubepage/commit/db49167b47377721bb7576d7ea254d6a47b06cbf))
* add a quick launch button and hover details on touchscreens ([174189e](https://github.com/maverickd650-labs/kubepage/commit/174189e43aeec9dde3bea3e9c97a5f69c4735db3))
* add a Renovate Operator widget ([b59b7c0](https://github.com/maverickd650-labs/kubepage/commit/b59b7c0d827cddba4fdb6f0a88e60b6e8f42afc3))
* add a Renovate Operator widget ([a9497e2](https://github.com/maverickd650-labs/kubepage/commit/a9497e293865543789f2dae3a600bf60f9840b6a))
* report a missing External Secrets permission in Ready ([194631c](https://github.com/maverickd650-labs/kubepage/commit/194631cedbe0a8a7869ffcf6713c7611113f3b48))
* report a missing External Secrets permission in Ready ([adeaa94](https://github.com/maverickd650-labs/kubepage/commit/adeaa9443a69deca63c444915fd7363f57ee0f35))


### Tests

* cover an empty answer about a permission ([c59cfc4](https://github.com/maverickd650-labs/kubepage/commit/c59cfc472094438522af97e13be082a33338a304))
* cover the full width of the page ([593e35a](https://github.com/maverickd650-labs/kubepage/commit/593e35afd1bcc1520ae4182aa5da187f56b11653))
* cover the longest wait between watch retries ([d1f774b](https://github.com/maverickd650-labs/kubepage/commit/d1f774b294f41086b830d5c3b8ca290213d1b4e5))
* open the built page in a real browser ([9410a6e](https://github.com/maverickd650-labs/kubepage/commit/9410a6e48554da0d8299881516ef39ac0b452762))
* open the built page in a real browser ([fb072bc](https://github.com/maverickd650-labs/kubepage/commit/fb072bcd40a7fdfb4c763b91c31436d5faf4c173))
* shorten the waits in the cluster tests ([6ed507e](https://github.com/maverickd650-labs/kubepage/commit/6ed507e64a82c08f8ceced7908a4fe17adb49b68))
* shorten the waits in the cluster tests ([2115329](https://github.com/maverickd650-labs/kubepage/commit/21153296244e0dcb739234bfcd81cdd55ab20349))


### Miscellaneous Chores

* **deps:** update ghcr.io/bjw-s-labs/helm/common docker tag to v5.5.2 ([be0b1ee](https://github.com/maverickd650-labs/kubepage/commit/be0b1ee5eff60aca27e84e66eeaa49f6521566fb))
* **deps:** update ghcr.io/bjw-s-labs/helm/common docker tag to v5.5.2 ([6c58cf2](https://github.com/maverickd650-labs/kubepage/commit/6c58cf2f898da89059d49517c9ebef59fbcdd250))
* wait 3 days before updating npm packages ([43d8f60](https://github.com/maverickd650-labs/kubepage/commit/43d8f605155c9b4d11c93bbc83ad16523ff54de1))
* wait 3 days before updating npm packages ([ba5608f](https://github.com/maverickd650-labs/kubepage/commit/ba5608f2f0ec18ebb251543f2ceefcda0b6e33f2))

## [0.3.0](https://github.com/maverickd650-labs/kubepage/compare/v0.2.0...v0.3.0) (2026-12-28)


### Features

* count the ExternalSecrets of a ClusterSecretStore ([40ae8da](https://github.com/maverickd650-labs/kubepage/commit/40ae8daa474e9527ba7122464935bb5ef9f53181))
* count the ExternalSecrets of a ClusterSecretStore ([557c6e2](https://github.com/maverickd650-labs/kubepage/commit/557c6e2153718c164eb486ea2914a82c9ed463af))
* generate the CRDs from TypeBox, support TrueNAS 28 and show drawing errors ([6446f7a](https://github.com/maverickd650-labs/kubepage/commit/6446f7ac5b67d38e562c148ae82b0b4359105d21))
* show a message when the page can't be drawn, instead of a blank page ([d0a79ce](https://github.com/maverickd650-labs/kubepage/commit/d0a79cea3a122d73dbfa658fef45d25c5738977b))
* support the sign-in that TrueNAS 28 needs, with a username in the truenas widget ([7d7dcdd](https://github.com/maverickd650-labs/kubepage/commit/7d7dcdd8870de29eed0c75e2f46a7a9181a3bb4e))


### Bug Fixes

* keep numbers on a returning tab, and make badges and header readings accessible ([63c3755](https://github.com/maverickd650-labs/kubepage/commit/63c375519bfb6af92708b0f4f2a8af79c3f4b960))
* keep numbers on a returning tab, and make badges and header readings accessible ([8e8a47d](https://github.com/maverickd650-labs/kubepage/commit/8e8a47d23cd19113f79c2e4a610056aaf10fb52a))


### Code Refactoring

* check that a TrueNAS answer has a request waiting for it by type ([2138190](https://github.com/maverickd650-labs/kubepage/commit/2138190a4ebc57d5b9d5e26b01383abc3f610bc3))
* generate the CRDs from TypeBox schemas, and give each app widget its own file ([f3e0b3a](https://github.com/maverickd650-labs/kubepage/commit/f3e0b3ace91cf7ee46ef1bf52e61c0b0fc8a033e))
* match TrueNAS's answers to the requests that wait for them ([13759fd](https://github.com/maverickd650-labs/kubepage/commit/13759fdfe6a4fd4fc41325dcedec13c5e43acfd7))
* replace cmdk with Base UI in quick launch ([26ebf06](https://github.com/maverickd650-labs/kubepage/commit/26ebf069b031b2c0dff39d12c742c633a805b6e1))
* replace cmdk with Base UI in quick launch ([57bbb8e](https://github.com/maverickd650-labs/kubepage/commit/57bbb8e790eb2021db4283757dedee03e5d33d95))


### Documentation

* bring the README up to date, and its version with each release ([28f442f](https://github.com/maverickd650-labs/kubepage/commit/28f442f46fc21e26381850d14ccb039f66737991))
* format the table of widgets ([ac6cba8](https://github.com/maverickd650-labs/kubepage/commit/ac6cba8e246901e693dd6ea883468a2f98d98167))
* say what an ExternalSecret can hold ([41c8726](https://github.com/maverickd650-labs/kubepage/commit/41c872657d3f999b49f3902b2d84412dcee45a79))


### Tests

* cover the last branches of the app widgets and the failure message ([f0a6bba](https://github.com/maverickd650-labs/kubepage/commit/f0a6bbaa8de388060742e6e8541788f238cc02a7))
* cover the last lines and branches of quick launch ([c0ef6e1](https://github.com/maverickd650-labs/kubepage/commit/c0ef6e1dc08f73406ecb73baacea0d263b2ec255))
* define ExternalSecrets before asking who may list them ([deaebed](https://github.com/maverickd650-labs/kubepage/commit/deaebed82128ce930568f0a4a4052e2c5473bceb))
* wait for the writes of every replica before comparing statuses ([57df65d](https://github.com/maverickd650-labs/kubepage/commit/57df65d149c949bd4ff85678f9e58b01ea556684))


### Miscellaneous Chores

* **deps:** update jdx/mise-action action to v5.7.1 ([34e6af8](https://github.com/maverickd650-labs/kubepage/commit/34e6af81262038ad0ae66f11b49a01f198e40361))
* **deps:** update jdx/mise-action action to v5.7.1 ([66b990f](https://github.com/maverickd650-labs/kubepage/commit/66b990f5ddfed10b4e983382654f3e912871fecd))
* remove an unused option from prepare-chart.sh ([1931d8c](https://github.com/maverickd650-labs/kubepage/commit/1931d8c7c1066eb8ff615c0ae3b8f1e2e084084b))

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
