# Data Extraction Agent (MVP)

A tenant-scoped web app where users ask natural-language questions about data extracted from web pages. It runs on Cloudflare Workers with D1 (database), R2 (file storage), and Workers AI, with a React and Vite front end.

The design notes are in [docs/design.md](docs/design.md) (in Japanese).

## Product overview

- Tenants, users, roles, and permissions, with SuperAdmin, Owner, and member roles.
- Data sources are web page URLs. Only URLs on the hosts allowed by configuration can be imported.
- Imported rows are stored per tenant and queried with questions answered by an AI model. Each answer cites the rows it came from.
- Single sign-on (OpenID Connect) and password login, with audit logs and operator error notices.

## Setup

```sh
npm ci
npm run db:migrate:staging
```

Cloudflare bindings and credentials are supplied through environment variables and are never committed. See `wrangler.toml` for the bindings.

## Environment variables

| Name                                                              | Where                                 | Purpose                                                                                                                                                                                                                                                                                         |
| ----------------------------------------------------------------- | ------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ALLOWED_IMPORT_HOSTS`                                            | Worker variable                       | Comma-separated hostnames that data source URLs may use, for example `store.example.com,other.example.com`. When unset, no host is allowed while `DATA_SOURCE_GENERALIZATION_ENABLED` is off; when it is on and the list is unset, any public https host is allowed.                            |
| `DATA_SOURCE_GENERALIZATION_ENABLED`                              | Worker variable                       | Set to exactly `true` to accept any https data source URL that resolves to a public address (internal, loopback, link-local and private addresses and URLs with credentials are refused). Any other value, or unset, keeps the allowed-hosts behavior. Default in `wrangler.toml` is `"false"`. |
| `MAIL_FROM`                                                       | Worker variable                       | Sender address for notification mail.                                                                                                                                                                                                                                                           |
| `OPERATOR_EMAIL`                                                  | Worker variable                       | Operator address that receives error notices.                                                                                                                                                                                                                                                   |
| `SES_REGION`, `SES_ENDPOINT`                                      | Worker variables                      | Amazon SES region and optional endpoint override.                                                                                                                                                                                                                                               |
| `WORKERS_AI_MODEL`, `GIT_COMMIT`                                  | Worker variables                      | AI model name, and the commit returned by `GET /api/health`.                                                                                                                                                                                                                                    |
| `SSO_SECRET_ENCRYPTION_KEY`                                       | Secret                                | 32-byte key in base64 or base64url, used to encrypt SSO client secrets. SSO routes answer 503 until it is set.                                                                                                                                                                                  |
| `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`                      | Secrets                               | Credentials for sending mail through SES.                                                                                                                                                                                                                                                       |
| `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN`                   | Environment and secret for deployment | Cloudflare account and API token used by Wrangler.                                                                                                                                                                                                                                              |
| `SES_TEST_ENDPOINT`                                               | Local only                            | Base URL of an SES-compatible server for the integration tests.                                                                                                                                                                                                                                 |
| `E2E_BASE_URL`, `E2E_SUPERADMIN_EMAIL`, `E2E_SUPERADMIN_PASSWORD` | End-to-end test only                  | The deployed app under test and a SuperAdmin account on it.                                                                                                                                                                                                                                     |
| `E2E_STORE_FIXTURE_ORIGIN`                                        | End-to-end test only                  | HTTPS origin that serves the pages in `e2e/fixtures/`. Its host must be listed in `ALLOWED_IMPORT_HOSTS` on the target.                                                                                                                                                                         |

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

The Playwright spec in `e2e/` drives a deployed environment through its UI. It imports four fixture pages from `e2e/fixtures/` through `E2E_STORE_FIXTURE_ORIGIN`.

```sh
npx playwright test
```

## Storybook

```sh
npm run storybook
npm run build-storybook
```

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

## License

MIT. See [LICENSE](LICENSE).
