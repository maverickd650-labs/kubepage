# kubepage

- Fields are declared in `config/crds/*.yaml`. `src/shared/crds.gen.ts` is generated from them with
  `npm run generate`; never edit it by hand.
- The design follows Homepage (gethomepage.dev), which is GPL-3.0. Match it from screenshots of the
  running app. Do not copy its source or styles.
- Keep to two resource kinds. Give every field a type, limit or enum so the API server can validate it.
- No state on disk or in memory that another replica would not also have.
- `npm test` skips the cluster tests until `scripts/get-envtest.sh` has been run. Run it first.
