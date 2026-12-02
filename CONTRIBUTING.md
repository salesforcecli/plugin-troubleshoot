## Contributing

1. Please read our [Code of Conduct](CODE_OF_CONDUCT.md).
1. Please create a new issue [here](https://github.com/forcedotcom/cli/issues) before starting any work so that we can also offer suggestions or let you know if there is already an effort in progress.
1. Fork this repository (external contributors) or branch off `main` (committers).
1. [Build the plugin locally](README.md#build).
1. Create a topic branch based on `main`. This is recommended but not required if contributing using a fork.
1. Edit the code in your fork/branch.
1. Write appropriate tests for your changes. Try to achieve at least 95% code coverage on any new code. No pull request will be accepted without associated tests.
1. Sign the Salesforce [CLA](#cla).
1. The CLI team will review your pull request and provide feedback.

### One-Time Setup

1. Install [Node.js](https://nodejs.org). Use the version specified in the `engines` field of package.json. If you work with multiple Node versions, consider using [nvm](https://github.com/nvm-sh/nvm).
1. Install [Yarn v1](https://classic.yarnpkg.com): `npm install --global yarn`. npm is only used to install Yarn. This repo installs and builds with Yarn, the same as [plugin-data](https://github.com/salesforcecli/plugin-data).
1. Configure [git commit signing](https://docs.github.com/en/authentication/managing-commit-signature-verification/about-commit-signature-verification).

### CLA

External contributors are required to sign a Contributor License
Agreement. You can do so by going to https://cla.salesforce.com/sign-cla.

## Branches

- We work in branches off of `main`.
- Our release (aka. _production_) branch is `main`.
- Our work happens in _topic_ branches (feature and/or bug-fix).
  - Feature as well as bug-fix branches are based on `main`
  - Branches _should_ be kept up-to-date using `rebase`

## Pull Requests

- Develop features and bug fixes in _topic_ branches off main, or forks.
- _Topic_ branches can live in forks (external contributors) or within this repository (internal contributors).
  - When creating _topic_ branches in this repository please prefix with `<initials>/`. For example: `mb/refactor-tests`.
- Use [conventional commits](https://www.conventionalcommits.org/en/v1.0.0/#summary) to drive semver versioning. Examples:
  - `chore: my chore message` --> No release
  - `fix: my fix message` --> Patch release
  - `feat: my feat message` --> Minor release
- PRs will be reviewed and merged by the CLI team.

## Testing

Every change needs tests. Unit tests and the large-volume tests use Mocha. NUTs use the [cli-plugins-testkit](https://github.com/salesforcecli/cli-plugins-testkit).

```bash
yarn test:only    # unit tests, including the 100,000 and 1,000,000 row mocks
yarn test         # unit tests, lint, JSON schema compare, command reference, and the command snapshot
yarn test:nuts    # help-level NUTs; these talk to a dev hub when a test needs an org
yarn lint
yarn format
yarn check:types
yarn check:soql
yarn check:org-writes
```

`yarn test:only` is the fast loop. `yarn test` is what the pre-push hook runs, together with `yarn build` and `yarn check:dead-code`.

Large-volume tests live in `behavior.test.ts` under each command and in `test/commands/troubleshoot/industries-cpq/check-compiled-data.test.ts`. `test/helpers/mock-org.ts` generates the rows and the fake bulk connection. There is no separate load-test script and no org call. The mocks currently cover:

- the shared bulk runner, for 100,000 and 1,000,000 streamed rows
- `check-catalog` attribute-assignment results and the catalog table
- `check-cart` asset-bundle `IN` lists and the cart table
- `check-compiled-data` rule-id `IN` lists and the fail-ids file, which keeps every id while the terminal prints at most 100

They do not generate a large result for every SOQL statement in every check. A new check that chunks an `IN` list, streams a bulk query, or prints one line per record needs its own case in that command's `behavior.test.ts`.

Query failures covered for each command are SOQL (`MALFORMED_QUERY`), Apex (`CANNOT_INSERT_UPDATE_ACTIVATE_ENTITY`), timeout (`ETIMEDOUT`, retried three times by the bulk runner), and authentication (`INVALID_SESSION_ID`, not retried).

## Messages and schemas

When a command's flags, help text, or `run()` return type change:

1. Update `messages/troubleshoot.industries-cpq.<command>.md`. Required headings are `summary`, `description`, `examples`, and `flags.<flag-name>.summary`.
2. Keep `oclif.topics` in `package.json` in sync for `troubleshoot` and `industries-cpq`.
3. Regenerate the schema and the command list in the README, then confirm the schema matches:

```bash
./bin/dev.js schema:generate
./bin/dev.js schema:compare
yarn oclif readme
```

`yarn test` runs `schema:compare` and `snapshot:compare`. A renamed command also updates `command-snapshot.json`. Delete the message file and the schema when the command file is deleted.

## Hooks

`yarn` installs the hooks through `prepare`.

- **pre-commit:** `yarn lint`, `yarn pretty-quick --staged`, `yarn check:types`, `yarn check:soql`, `yarn check:org-writes`
- **commit-msg:** `yarn commitlint --edit` (conventional commits)
- **pre-push:** `yarn build`, `yarn test`, `yarn check:dead-code`

`pretty-quick` and `commitlint` are installed with `@salesforce/dev-scripts`. They are not direct dependencies in `package.json`.

## Debugging

Refer to the [Salesforce CLI Plugin Developer Guide](https://developer.salesforce.com/docs/platform/salesforce-cli-plugin/guide/debug-plugin.html) for debugging tips.

## Useful Yarn Commands

- `yarn build` — compile TypeScript and lint
- `yarn compile` — compile TypeScript to `lib/`
- `yarn test:only` — unit tests, including the mocked large-volume tests
- `yarn test` — unit tests plus lint, schema compare, command reference, and the command snapshot
- `yarn test:nuts` — NUTs
- `yarn lint` — ESLint on `src` and `test`
- `yarn format` — Prettier
- `yarn check:types` — `tsc --noEmit` for `src` and `test`
- `yarn check:soql` — SOQL string checks in `scripts/check-soql-escape.mjs`
- `yarn check:org-writes` — rejects org create, update, delete, request, Apex, and Metadata API calls in `src`
- `yarn check:dead-code` — knip
