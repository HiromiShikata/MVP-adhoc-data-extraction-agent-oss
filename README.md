# Data Extraction Agent (MVP)

A tenant-scoped web app where users ask natural-language questions about data extracted from web pages. It runs on Cloudflare Workers with D1 (database), R2 (file storage), and Workers AI, with a React and Vite front end.

The design notes are in [docs/design.md](docs/design.md) (in Japanese).

## Product overview

- Tenants, users, roles, and permissions, with SuperAdmin, Owner, and member roles.
- Data sources are web page URLs. Only URLs on the hosts allowed by configuration can be imported.
- Imported rows are stored per tenant and queried with questions answered by an AI model. Each answer cites the rows it came from.
- Single sign-on (OpenID Connect) and password login, with audit logs and operator error notices.
- Optional two-factor authentication with recovery codes, off by default. SSO sign-ins are not asked for a two-factor code.

## Setup

```sh
npm ci
npm run db:migrate:staging
```

Cloudflare bindings and credentials are supplied through environment variables and are never committed. See `wrangler.toml` for the bindings.

## Environment variables

| Name                                                              | Where                                 | Purpose                                                                                                                                     |
| ----------------------------------------------------------------- | ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `ALLOWED_IMPORT_HOSTS`                                            | Worker variable                       | Comma-separated hostnames that data source URLs may use, for example `store.example.com,other.example.com`. When unset, no host is allowed. |
| `MAIL_FROM`                                                       | Worker variable                       | Sender address for notification mail.                                                                                                       |
| `OPERATOR_EMAIL`                                                  | Worker variable                       | Operator address that receives error notices.                                                                                               |
| `SES_REGION`, `SES_ENDPOINT`                                      | Worker variables                      | Amazon SES region and optional endpoint override.                                                                                           |
| `WORKERS_AI_MODEL`, `GIT_COMMIT`                                  | Worker variables                      | AI model name, and the commit returned by `GET /api/health`.                                                                                |
| `SSO_SECRET_ENCRYPTION_KEY`                                       | Secret                                | 32-byte key in base64 or base64url, used to encrypt SSO client secrets. SSO routes answer 503 until it is set.                              |
| `TWO_FACTOR_ENABLED`                                              | Worker variable                       | Two-factor authentication is ON only when exactly `true`; the default is `false`. The web build reads the same value from `wrangler.toml`.  |
| `VITE_TWO_FACTOR_ENABLED`                                         | Web build environment variable        | Optional override of `TWO_FACTOR_ENABLED` for the web build only.                                                                           |
| `TOTP_ENCRYPTION_KEY`                                             | Secret                                | 32-byte key in base64, used to encrypt TOTP secrets. Set it before turning two-factor authentication on.                                    |
| `E2E_TWO_FACTOR`, `E2E_EMAIL`, `E2E_PASSWORD`                     | End-to-end test only                  | `on` or `off` to match the target, and the account that `e2e/two-factor.spec.ts` signs in with.                                             |
| `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`                      | Secrets                               | Credentials for sending mail through SES.                                                                                                   |
| `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN`                   | Environment and secret for deployment | Cloudflare account and API token used by Wrangler.                                                                                          |
| `SES_TEST_ENDPOINT`                                               | Local only                            | Base URL of an SES-compatible server for the integration tests.                                                                             |
| `E2E_BASE_URL`, `E2E_SUPERADMIN_EMAIL`, `E2E_SUPERADMIN_PASSWORD` | End-to-end test only                  | The app under test and a SuperAdmin on it. `e2e/environment/run-flags.mjs` sets these for the local stacks.                                 |
| `E2E_STORE_FIXTURE_ORIGIN`                                        | End-to-end test only                  | HTTPS origin that serves the pages in `e2e/fixtures/`. Its host must be listed in `ALLOWED_IMPORT_HOSTS` on the target.                     |

## Local development

```sh
npm run dev
```

- Set `ALLOW_UNLIMITED_ENTRY_FOR_LOCAL_DEVELOPMENT=true` in a local `.dev.vars` file to turn off entry rate limits for local development only; without the bindings, the entries answer 503.

## Tests and checks

```sh
npm run lint
npm run typecheck
npx vitest run
npm run build
```

Integration tests for SES need an SES-compatible server running locally. Pass its base URL in `SES_TEST_ENDPOINT`, and verify the sender identity on that server first.

```sh
SES_TEST_ENDPOINT=http://127.0.0.1:5055 npm run test:integration
```

## End-to-end tests

`npm run e2e` runs the Playwright suite against two local stacks. It needs no Cloudflare, AWS, or Stripe account.

- `on`: every setting listed in `e2e/flags-on.txt` is ON.
- `off`: every setting is at its default, OFF.

Each stack is a `wrangler dev` process with its own fresh local D1 (every file in `migrations/` applied, one SuperAdmin seeded) and local R2. Mail goes to a fake SES endpoint that keeps the messages, and the import fixtures are served over local HTTPS. The runner writes `wrangler.e2e.toml` and `.e2e/`; both are git-ignored. `wrangler.e2e.toml` is `wrangler.toml` with its `[ai]` table removed and `main` pointed at `e2e/environment/worker-entry.ts`. That entry runs the real Worker with the AI binding replaced by `e2e/environment/fake-workers-ai.ts`, which returns fixed answers. `wrangler.toml` itself keeps the real entry and binding, so the fake is not reachable from the default or staging environment.

The Playwright projects are:

- `flags-on`: every spec except `*-disabled.spec.ts`, `e2e/ai-question-real.spec.ts`, and `e2e/ui-layout.spec.ts`.
- `flags-off`: the `*-disabled.spec.ts` specs, `e2e/slice1.spec.ts`, and `e2e/ai-question.spec.ts`. The baseline and AI journeys must pass in both stacks.
- `storybook`: `e2e/ui-layout.spec.ts`. It runs against a static Storybook build in its own CI job, not in `npm run e2e`.
- `real-ai`: `e2e/ai-question-real.spec.ts`. It is not part of `npm run e2e`.

Run once per machine first: `npx playwright install chromium`.

```sh
npm run e2e          # start both stacks, run both projects, stop the stacks
npm run e2e:serve    # start both stacks and keep them running
```

### Adding a feature

1. Add the Worker setting name to `e2e/flags-on.txt`, one per line. Read it in the Worker as `NAME` and in the web build as `import.meta.env.VITE_NAME`. The runner sets both to `true` for the ON stack only.
2. Name a feature spec `e2e/<feature>.spec.ts`, which runs in `flags-on`. Name a spec that checks the feature is hidden while OFF `e2e/<feature>-disabled.spec.ts`, which runs in `flags-off`.
3. If a spec reads its own switch from the environment, set it in `specSwitches` in `e2e/environment/run-flags.mjs`.
4. Do not use `if` or early returns in a spec. Select the project by file name instead.

### AI question scenario

`e2e/ai-question.spec.ts` runs in CI on the `flags-on` stack. Its AI binding is the fixed-answer stand-in: for a question that asks for store names and addresses it runs one `SELECT` and submits the columns, and for any other question it files a spot-support request. The scenario steps live in `e2e/support/ai-question-journey.ts`.

`e2e/ai-question-real.spec.ts` runs the same steps against the real AI model. It is excluded from CI. Run it by hand against a deployed environment with `E2E_BASE_URL` and the `E2E_*` variables set: `npm run e2e:real-ai`.

## Storybook

```sh
npm run storybook
npm run build-storybook
```

CI's `storybook` job builds Storybook, serves `storybook-static` on port 6006, and runs `e2e/ui-layout.spec.ts` with `STORYBOOK_URL` set. Run the same check locally with `STORYBOOK_URL=<url> npx playwright test --project=storybook`.

## Deployment

Staging is deployed with `npm run deploy:staging`.

Production is deployed by the `deploy-production` workflow, which runs manually. It accepts a 40-character commit SHA that must already be on `main`.

```sh
gh workflow run deploy-production.yml --ref main -f target=production -f commit=<40-character SHA>
```

## Creating a SuperAdmin

The script reads `SUPERADMIN_EMAIL`, `SUPERADMIN_NAME`, and `SUPERADMIN_PASSWORD` from the environment and inserts the user into D1. The default target is staging. Use `--env production` for production or `--local` for the local database.

```sh
SUPERADMIN_EMAIL=<email> SUPERADMIN_NAME=<name> SUPERADMIN_PASSWORD=<password> npm run create-super-admin -- --env staging
```

## Pre-push gate

The pre-push hook in `.githooks/pre-push` runs, in order:

1. `npm run lint`
2. `npm run typecheck`
3. `npx vitest run --changed origin/main`, which runs only the test files affected by the diff against `origin/main`

A failing step stops the push with a non-zero exit status. The hook runs the changed tests with one test worker (`--maxWorkers=1`), so that it passes on a loaded machine without a per-test timeout increase or retries.

The `ci` job of `.github/workflows/ci.yml` runs the tests affected by the change on every pull request. Do not bypass the hook with `--no-verify`.

## License

MIT. See [LICENSE](LICENSE).
