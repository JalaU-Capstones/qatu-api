# Qatu Marketplace Backend API

[![CI Status](https://github.com/JalaU-Capstones/qatu-api/actions/workflows/ci.yml/badge.svg)](https://github.com/JalaU-Capstones/qatu-api/actions/workflows/ci.yml)
[![CD Status](https://github.com/JalaU-Capstones/qatu-api/actions/workflows/cd.yml/badge.svg)](https://github.com/JalaU-Capstones/qatu-api/actions/workflows/cd.yml)

Qatu (Quechua word for "store") is an online digital marketplace where sellers can offer products to buyers.

## Quick Start (local development)

> **Bootstrap order matters.** See `.docs/MIGRATIONS.md` for the canonical sequence (`supabase start` → `supabase db reset` → `db:migrate` → `db:seed`).

## CI/CD and Image Publishing

- GitLab CI and GitHub Actions are mirrored and must maintain job/condition parity.
- Image creation and publication are allowed only for exact tags `vX.Y.Z`, `DEV-X.Y.Z`, or `LTS-X.Y.Z`.
- Branch builds and non-matching tags do not build or publish images.
- There is no manual image publish workflow. The tag version must match `package.json.version`.
- All CI jobs must pass before image publication, the development recreate, or main-branch CD promotion. GitHub CD uses `workflow_run` after successful `main` CI; GitLab CD uses explicit `needs` dependencies.
- An exact git tag `vX.Y.Z` deploys `DEV-X.Y.Z` to development with Ansible Recreate. Production is deployed automatically after migrate/acceptance/promotion gates with the tracking Blue/Green playbook.
- Production CD is Blue/Green: `qatu-api-blue` and `qatu-api-green` are deployed one at a time, the inactive slot is validated, and `qatu-lb` switches only after success. GitLab and GitHub CD both run migrate -> acceptance -> promote -> deploy-prod in strict order.

## Commit Message Governance

- Commits must not contain `Co-authored-by:` trailers, regardless of the author identity.
- Enable the hook once per clone: `git config core.hooksPath .githooks`.
- The hook runs `scripts/check-commit-msg.sh`; both CI platforms run the same script in the `compile` job, so `git commit --no-verify` does not bypass enforcement.
- See [ADR-037: Commit Trailer Governance](https://github.com/JalaU-Capstones/grupo-2.wiki/blob/main/ADR-037-Commit-Trailer-Governance.md).

## Tech Stack

- **Language:** JavaScript (Node.js)
- **Framework:** Express.js
- **Architecture:** Onion Architecture
- **Database:** PostgreSQL (Sequelize ORM)
- **Authentication:** Supabase Auth
- **Messaging:** RabbitMQ
- **Testing:** Vitest, Supertest, Testcontainers

## Prerequisites

- Node.js v26.x
- pnpm v11.x
- Docker and Docker Compose

## Getting Started

1. **Clone the repository:**

   ```bash
   git clone git@github.com:JalaU-Capstones/qatu-api.git
   cd qatu-api
   ```

2. **Install dependencies:**

   ```bash
   make install
   ```

3. **Environment Setup:**

   ```bash
   cp .env.example .env
   ```

   The example defaults to local Supabase CLI for development. Supabase CLI
   is development-only; production uses Supabase Cloud. See the
   [Supabase Setup Guide](.docs/supabase/SETUP.md).

   For the complete password-recovery delivery runbook (local Inbucket,
   token-hash template, Cloud URL allowlist, custom SMTP, ADR-022 and SP-35),
   see [.docs/PASSWORD-RECOVERY.md](.docs/PASSWORD-RECOVERY.md).
   Avatar storage uses Supabase Storage — see [.docs/SUPABASE-STORAGE-SETUP.md](.docs/SUPABASE-STORAGE-SETUP.md) for bucket configuration.

4. **Start Infrastructure:**

   ```bash
   make docker-up
   ```

5. **Run Migrations:**

   ```bash
   make db-migrate
   make db-seed
   ```

6. **Start Development Server:**
   ```bash
   make dev
   ```

### Verify the catalog endpoint

After `make db:migrate && make db-seed && make dev`, run:

```bash
curl -s 'http://localhost:3000/v1/products?page=1&limit=20' | jq
```

Expected: `200` with `meta.total = 25` (from the sample seeder) and `meta.total_pages = 2`.

### Verify search and filters

With the same seeded data you can try the US-06 scenarios:

```bash
# Keyword search (partial words work: "phone" finds "Headphones")
curl -s 'http://localhost:3000/v1/products?search=phone' | jq '{total: .meta.total, names: [.data[].name]}'

# Filter by category (take the id from GET /v1/categories)
curl -s 'http://localhost:3000/v1/categories' | jq '.data[] | {id, name}'
curl -s "http://localhost:3000/v1/products?category_id=<CATEGORY_ID>" | jq '.meta'

# Price range and combined filters
curl -s 'http://localhost:3000/v1/products?min_price=100&max_price=500' | jq '.meta'
curl -s "http://localhost:3000/v1/products?search=phone&category_id=<CATEGORY_ID>&min_price=100&max_price=500" | jq '.meta'

# No results: 200 with an empty list
curl -s 'http://localhost:3000/v1/products?search=zzzzzz' | jq '{data, meta}'
```

An inverted range (`min_price=500&max_price=100`) returns `400 VALIDATION_ERROR`.

### Verify input validation

```bash
# Malformed query: 400 and the field name
curl -s 'http://localhost:3000/v1/products?page=abc' | jq '.error'

# SQL text in search is data: 200, the statement is not executed
curl -sG 'http://localhost:3000/v1/products' --data-urlencode "search='; DROP TABLE products;--" | jq '.meta'

# sort_by outside the allow-list: 400
curl -s 'http://localhost:3000/v1/products?sort_by=price;DROP' | jq '.error.details'
```

## Deployment (development / production)

Set `DEPLOY_MODE=development` and use the local Supabase CLI URL and database
connection for development:

```bash
cp .env.example .env
docker compose -f docker-compose.yml -f docker-compose.dev.yml up
```

For production, set `DEPLOY_MODE=production`, `NODE_ENV=production`, and use
the Supabase Cloud database connection string and project URL. Store runtime
credentials in the deployment secret store (Ansible Vault for the supplied
deployment). Do not use local Supabase CLI endpoints on production hosts.

```bash
docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d
```

See [`.docs/CONTAINERIZATION.md`](./.docs/CONTAINERIZATION.md) for network
topology, container health checks, and CI image publishing.

### Deployment strategy verification

**Development: recreate**

`deploy-dev` is a Development-only recreate flow:

1. Push an exact `vX.Y.Z` git tag after the corresponding CI image publication.
2. `scripts/deploy-dev-api.sh` resolves `DEV-X.Y.Z` from the tag or explicit
   `DEV_API_IMAGE` / `DEV_API_IMAGE_VERSION` variables.
3. `playbooks/deploy-dev-api.yml` requires a `DEV-X.Y.Z` image and sets
   `qatu_api_recreate: always`; it replaces `qatu-api`.
4. An in-container `GET /health` probe must succeed before the job passes.
5. Verify the temporary SSH/Vault `.env` files are mode `600` and removed by
   the script exit trap.

**Production: Blue/Green**

`deploy-prod` is separate from the Development recreate flow:

1. `PROD_API_IMAGE` / `PROD_API_IMAGE_VERSION` are optional. When omitted,
   `deploy-prod-api.sh` queries GHCR and selects the highest published
   `LTS-X.Y.Z` tag.
2. `qatu-api-green` stages the exact target on `5001:3000` while
   `qatu-api-blue` remains live on `5000:3000`.
3. Docker `running healthy`, in-container `/health`, and optional reference
   seeding must pass before `qatu-lb` switches to Green.
4. Blue is stopped, removed, recreated with the exact validated image on
   `5000:3000`, and health-checked; LB is then switched back to Blue.
5. Green is removed. Blue owns `5000` and
   `/opt/qatu/api/blue-green-state/active-slot` records `blue`.

Production never uses `latest`, `DEV-*`, or `v*`. Explicit image and version
values must use the same `LTS-X.Y.Z` tag.

Local validation for both strategies is:

```bash
sh -n scripts/deploy-dev-api.sh scripts/deploy-prod-api.sh
dash scripts/deploy-dev-api.sh   # use the mocked/stubbed harness only
dash scripts/deploy-prod-api.sh  # use the mocked/stubbed harness only
pnpm lint
pnpm format:check
pnpm test
```

## Environment Variables Reference

| Variable                    | Purpose                                                       | Development value                                                    | Production value                                        |
| --------------------------- | ------------------------------------------------------------- | -------------------------------------------------------------------- | ------------------------------------------------------- |
| `DEPLOY_MODE`               | Selects the documented deployment configuration               | `development`                                                        | `production`                                            |
| `NODE_ENV`                  | Node.js runtime mode                                          | `development`                                                        | `production`                                            |
| `DATABASE_URL`              | PostgreSQL connection                                         | Local Supabase CLI connection                                        | Supabase Cloud connection string with `sslmode=require` |
| `SUPABASE_URL`              | Supabase Auth and API origin                                  | Local Supabase URL (`http://host.docker.internal:54321` from Docker) | `https://<project>.supabase.co`                         |
| `SUPABASE_ANON_KEY`         | Public Supabase key used by API integrations                  | Local project's anon key                                             | Cloud project's anon key                                |
| `SUPABASE_SERVICE_ROLE_KEY` | Server-side privileged Supabase access                        | Local project's service-role key                                     | Cloud project's service-role key                        |
| `JWT_SECRET`                | Verifies Supabase JWTs                                        | Local development secret                                             | Production secret stored in Ansible Vault               |
| `RABBITMQ_URL`              | API connection to the broker                                  | `amqp://...@rabbitmq:5672`                                           | Broker URL on the private Docker network                |
| `RABBITMQ_ENABLED`          | Enables asynchronous event publishing                         | `false` by default                                                   | `true`                                                  |
| `FRONTEND_URL`              | Canonical browser origin used for auth and recovery redirects | `http://localhost:5173`                                              | Public client origin                                    |
| `ALLOWED_ORIGINS`           | CORS allowlist                                                | Local client origin(s)                                               | Public client origin(s)                                 |
| `PUBLIC_APP_URL`            | Optional image URL rewrite prefix                             | Empty (direct Storage URLs)                                          | Empty (direct Cloud Storage URLs)                       |

`SUPABASE_SERVICE_ROLE_KEY`, `JWT_SECRET`, `DATABASE_URL`, and broker
credentials are server-only secrets. Production values must not be committed
or passed to the client build.

## Secrets & Security Notes

Keep `.env` files out of version control. Production secrets are maintained in
encrypted Ansible Vault files; use a secrets manager with equivalent access
controls elsewhere. The Supabase anon key is public, but the service-role key
is privileged and must never be embedded in the frontend.

## Troubleshooting

- **API cannot connect to Supabase:** verify `DEPLOY_MODE` and check that local
  Supabase CLI URLs are used only for development; production must use Cloud.
- **Client requests fail:** verify the API container is healthy on `qatu-net`,
  and that the client calls `/v1` through the reverse proxy.
- **Startup fails due to missing variables:** compare `.env` with
  `.env.example`; for production check the rendered Ansible environment.

## CI/CD Pipeline

The API uses **GitLab CI**, plus a mirror on **GitHub Actions**. See [.docs/CI.md](.docs/CI.md) for the full guide.

### Pipeline stages

| #   | Stage         | Purpose                                                              | Runs on                |
| --- | ------------- | -------------------------------------------------------------------- | ---------------------- |
| 1   | `compile`     | ESLint + Prettier + OpenAPI bundle/validate + security audit         | all branches + tags    |
| 2   | `build`       | Source syntax check (`node --check`) + production dependency install | all branches + tags    |
| 3   | `test`        | Unit tests with Postgres 17 service                                  | all branches + tags    |
| 4   | `coverage`    | Coverage report (Cobertura artifact)                                 | all branches + tags    |
| 5   | `build-image` | Validate the runtime image. Does not push                            | exact SemVer tags only |
| 6   | `push-image`  | Publish `vX.Y.Z`, `DEV-X.Y.Z`, and `latest`                          | exact SemVer tags only |
| 7   | `deploy-dev`  | Recreate the Development API from `DEV-X.Y.Z` and check `/health`    | exact `vX.Y.Z` tag     |
| 8   | `migrate`     | Apply pending Development migrations, then wait for `/health`        | `main` only            |
| 9   | `acceptance`  | Curl the deployed Development API (public 200 and protected 401)     | `main` only            |
| 10  | `promote`     | Copy the tested `DEV-X.Y.Z` digest to `LTS-X.Y.Z` on both registries | `main` only            |

A git tag `vX.Y.Z` publishes Docker tags `vX.Y.Z`, `DEV-X.Y.Z`, and `latest`. No `pipeline-*` tag is published. On `main`, `migrate` and `acceptance` run first. `promote` then copies that `DEV` digest to `LTS-X.Y.Z`. Production SSH deployment stays a manual Ansible run. CI does not open a shell on the production server.

### CD pipeline

1. Tests pass on the `vX.Y.Z` tag pipeline, then `push-image` publishes `vX.Y.Z`, `DEV-X.Y.Z`, and `latest`.
2. `deploy-dev` recreates the Development API container from `DEV-X.Y.Z`. The job fails if `/health` does not answer. `DEV-*` and `LTS-*` git tags do not deploy.
3. A push to `main` runs `migrate`, then `acceptance` against the deployed Development API.
4. If those jobs pass, `promote` publishes `LTS-X.Y.Z` with the same digest to GHCR and the GitLab registry.
5. `deploy-prod` deploys that LTS image through the tracking Blue/Green playbook after promotion passes.

The LTS promotion script accepts an existing tag only when its digest matches the source or it is a one-manifest index whose sole child matches the source digest. Other digest mismatches remain blocked. Newly created tags use `--prefer-index=false` to avoid introducing a wrapper index for a single-manifest image.

### CD variables and secrets

Set these in the CI provider. Do not commit real values.

| Name                              | Status                                        | Scope                                       | Purpose / format                                                     |
| --------------------------------- | --------------------------------------------- | ------------------------------------------- | -------------------------------------------------------------------- |
| `DEV_TARGET_HOST_IP`              | Mandatory                                     | GitHub variable / GitLab protected variable | Development target IP or hostname                                    |
| `DEV_TARGET_SSH_USER`             | Mandatory                                     | GitHub variable / GitLab protected variable | Development SSH user                                                 |
| `DEV_BASTION_HOST`                | Mandatory                                     | GitHub variable / GitLab protected variable | Development bastion hostname                                         |
| `DEV_BASTION_USER`                | Mandatory                                     | GitHub variable / GitLab protected variable | Development bastion user                                             |
| `DEV_PUBLIC_HOSTNAME`             | Mandatory                                     | GitHub variable / GitLab protected variable | Development public hostname                                          |
| `DEV_VAULT_YML`                   | Mandatory                                     | GitHub/GitLab secret or file variable       | Encrypted development Ansible Vault YAML                             |
| `DEV_VAULT_PASSWORD`              | Mandatory                                     | GitHub/GitLab masked secret                 | Development Vault password                                           |
| `DEV_TARGET_SSH_KEY`              | Mandatory                                     | GitHub/GitLab secret or file variable       | Development target PEM private key                                   |
| `DEV_BASTION_SSH_KEY`             | Mandatory                                     | GitHub/GitLab secret or file variable       | Development bastion PEM private key                                  |
| `DEV_API_IMAGE`                   | Optional                                      | Development deploy                          | Explicit image, for example `ghcr.io/org/qatu-api:DEV-3.3.0`         |
| `DEV_API_IMAGE_VERSION`           | Optional                                      | Development deploy                          | `DEV-X.Y.Z`; if set it must match `DEV_API_IMAGE`                    |
| `DEV_REGISTRY_REPOSITORY`         | Optional                                      | Latest-tag lookup                           | Repository path; defaults to `ghcr.io/jalau-capstones/qatu-api`      |
| `DEV_REGISTRY_HOST`               | Optional                                      | Latest-tag lookup                           | Registry host; defaults to `ghcr.io`                                 |
| `DEV_REGISTRY_TOKEN`              | Optional secret                               | Latest-tag lookup                           | Registry credential for authenticated/rate-limited lookups           |
| `DEV_FRONTEND_URL`                | Optional                                      | Development Ansible                         | Frontend URL override                                                |
| `DEV_API_URL`                     | Optional                                      | Development Ansible                         | API URL override                                                     |
| `DEV_CORS_ALLOWED_ORIGINS`        | Optional                                      | Development Ansible                         | CORS allowlist override                                              |
| `PROD_TARGET_HOST_IP`             | Mandatory                                     | GitHub variable / GitLab protected variable | Production target IP or hostname                                     |
| `PROD_TARGET_SSH_USER`            | Mandatory                                     | GitHub variable / GitLab protected variable | Production SSH user                                                  |
| `PROD_BASTION_HOST`               | Mandatory                                     | GitHub variable / GitLab protected variable | Production bastion hostname                                          |
| `PROD_BASTION_USER`               | Mandatory                                     | GitHub variable / GitLab protected variable | Production bastion user                                              |
| `PROD_PUBLIC_HOSTNAME`            | Mandatory                                     | GitHub variable / GitLab protected variable | Production public hostname                                           |
| `PROD_API_IMAGE`                  | Mandatory                                     | GitHub variable / GitLab protected variable | Exact image, for example `ghcr.io/org/qatu-api:LTS-3.3.0`            |
| `PROD_API_IMAGE_VERSION`          | Mandatory                                     | GitHub variable / GitLab protected variable | Exact `LTS-X.Y.Z`; must match `PROD_API_IMAGE`                       |
| `PROD_VAULT_YML`                  | Mandatory                                     | GitHub/GitLab secret or file variable       | Encrypted production Ansible Vault YAML                              |
| `PROD_VAULT_PASSWORD`             | Mandatory                                     | GitHub/GitLab masked secret                 | Production Vault password                                            |
| `PROD_TARGET_SSH_KEY`             | Mandatory                                     | GitHub/GitLab secret or file variable       | Production target PEM private key                                    |
| `PROD_BASTION_SSH_KEY`            | Mandatory                                     | GitHub/GitLab secret or file variable       | Production bastion PEM private key                                   |
| `ACCEPTANCE_BASE_URL`             | Mandatory for acceptance/CD                   | GitHub/GitLab variable                      | Public or private acceptance test base URL                           |
| `CD_DATABASE_URL`                 | Optional unless migration command requires it | GitHub/GitLab secret                        | Development database URL for migration CD                            |
| `TRACKING_CLONE_TOKEN`            | Optional                                      | GitHub/GitLab secret / CI variable          | Optional private tracking repository checkout token                  |
| `TRACKING_REF`                    | Optional                                      | Deploy scripts                              | Tracking branch; defaults to `main`                                  |
| `TRACKING_REPO_URL`               | Optional                                      | Development/production deploy scripts       | Defaults to `https://github.com/JalaU-Capstones/tracking.git`        |
| `TRACKING_REPOSITORY`             | Optional alias                                | Development/production deploy scripts       | Alias for `TRACKING_REPO_URL`; conflicting values are rejected       |
| `GITLAB_IMAGE`                    | Optional                                      | GitHub variable                             | GitLab image override; GitLab uses `$CI_REGISTRY_IMAGE`              |
| `GITLAB_REGISTRY`                 | Optional                                      | GitHub/GitLab promotion                     | GitLab registry hostname                                             |
| `GITLAB_REGISTRY_USER`            | Optional                                      | GitHub/GitLab promotion secret              | GitLab registry username                                             |
| `GITLAB_REGISTRY_PASSWORD`        | Optional                                      | GitHub/GitLab promotion secret              | GitLab registry password/token                                       |
| `GHCR_USERNAME`                   | Optional/not used                             | GitHub promotion uses `GITHUB_TOKEN`        | Placeholder only; do not configure credentials                       |
| `GHCR_TOKEN`                      | Optional/not used                             | GitHub promotion uses `GITHUB_TOKEN`        | Placeholder only; do not configure credentials                       |
| `LTS_OUTAGE_NOTE`                 | Optional                                      | GitHub/GitLab variable                      | Operator/provider outage note only                                   |
| `LTS_RESYNC`                      | Optional                                      | GitHub/GitLab promote env                   | `true` permits repair of a matching release LTS tag; default `false` |
| `SONAR_TOKEN`                     | Mandatory for Sonar scan                      | GitHub/GitLab secret                        | SonarQube authentication token                                       |
| `SONAR_HOST_URL`                  | Mandatory for Sonar scan                      | GitHub/GitLab secret or variable            | SonarQube endpoint                                                   |
| `DEPLOY_FORCE`                    | Optional                                      | Deploy script/playbook env                  | `true` forces a same-version cutover; default `false`                |
| `SMOKE_RETRIES`                   | Optional                                      | Deploy playbook env                         | Smoke attempts per check; default `8`                                |
| `SMOKE_RETRY_DELAY`               | Optional                                      | Deploy playbook env                         | Seconds between smoke attempts; default `3`                          |
| `SMOKE_TIMEOUT`                   | Optional                                      | Deploy playbook env                         | Per-curl timeout seconds; default `5`; overall target timeout `180`  |
| `API_IMAGE` / `API_IMAGE_VERSION` | Optional alias                                | Deploy script/playbook env                  | Aliases for `PROD_API_IMAGE*` candidates                             |

The development deploy is tag-triggered and stays in `deploy-dev`, not `cd.yml`.
This preserves exact `vX.Y.Z`/`DEV-X.Y.Z` tag behavior and avoids coupling it
to the main-branch `workflow_run` chain used for migrate, acceptance, promotion,
and production Blue/Green deployment.

`CD_DATABASE_URL` is the Development database URL. Set it only when the runner can reach that database. When it is unset, `scripts/cd-migrate.sh` does not open the database: `docker/entrypoint.sh` already runs `db:migrate` before the API listens, and the job waits until `GET /health` returns 200.

`deploy-dev` reads the development vault and two SSH keys from CI variables and clones the public GitHub `tracking` repository anonymously by default. `TRACKING_CLONE_TOKEN` or `CI_JOB_TOKEN` is optional and is used only for a private/custom tracking repository. The scripts require `TRACKING_REPO_URL` and `TRACKING_REPOSITORY` to agree when both are set and otherwise default to `https://github.com/JalaU-Capstones/tracking.git`. Temporary `.env` and Vault/key files are mode `600` and removed by an exit trap.

Development deployment image selection:

1. If `DEV_API_IMAGE` is set, it must use a `DEV-X.Y.Z` tag. `DEV_API_IMAGE_VERSION`
   is optional but must match the image tag when present.
2. Otherwise, if `DEV_API_IMAGE_VERSION` is set, it must be `DEV-X.Y.Z`.
3. Otherwise, an exact `vX.Y.Z` or `DEV-X.Y.Z` pipeline tag supplies the version.
4. For a manual/local invocation with no pinned tag, the script queries the
   registry and semantically selects the maximum published `DEV-X.Y.Z`.
   Registry/authentication/rate-limit errors and a missing tag stop the deploy.

Production deployment never falls back to `latest`, `DEV-*`, or `v*`.
See [Production Blue/Green release and rollback](.docs/BLUE-GREEN-PRODUCTION.md)
for candidate resolution, initial/cold-start behavior, smoke checks, rollback,
and `502 Bad Gateway` troubleshooting.
`PROD_API_IMAGE` and `PROD_API_IMAGE_VERSION` are optional explicit overrides.
When omitted together, deploy-prod queries GHCR and chooses the highest
published `LTS-X.Y.Z` tag. If one or both are provided, they must resolve to
the same approved `LTS-X.Y.Z` tag.

### Workflow and script variable audit

These repository-configurable inputs are consumed by `.github/workflows/`,
`.gitlab-ci.yml`, `scripts/`, or the deploy scripts. Examples are formats, not
real credentials.

| Name                                                                                                                 | Type                               | Purpose / expected format                                                                |
| -------------------------------------------------------------------------------------------------------------------- | ---------------------------------- | ---------------------------------------------------------------------------------------- |
| `DEV_TARGET_HOST_IP`, `DEV_TARGET_SSH_USER`, `DEV_BASTION_HOST`, `DEV_BASTION_USER`, `DEV_PUBLIC_HOSTNAME`           | Plain variables                    | Development SSH and public-host configuration.                                           |
| `DEV_FRONTEND_URL`, `DEV_API_URL`, `DEV_CORS_ALLOWED_ORIGINS`                                                        | Plain variables                    | Development URL and CORS overrides.                                                      |
| `DEV_API_IMAGE`, `DEV_API_IMAGE_VERSION`, `API_HOST_PORT`, `API_INTERNAL_PORT`                                       | Plain variables                    | Development image and ports; version is `DEV-X.Y.Z`.                                     |
| `DEV_REGISTRY_REPOSITORY`, `DEV_REGISTRY_HOST`                                                                       | Plain variables                    | Optional registry/tag lookup settings.                                                   |
| `DEV_VAULT_PASSWORD`, `DEV_VAULT_YML`, `DEV_TARGET_SSH_KEY`, `DEV_BASTION_SSH_KEY`, `DEV_REGISTRY_TOKEN`             | Secrets/file variables             | Development vault, SSH keys, and registry lookup credential.                             |
| `PROD_TARGET_HOST_IP`, `PROD_TARGET_SSH_USER`, `PROD_BASTION_HOST`, `PROD_BASTION_USER`, `PROD_PUBLIC_HOSTNAME`      | Plain variables                    | Production connection settings.                                                          |
| `PROD_FRONTEND_URL`, `PROD_API_URL`, `PROD_CORS_ALLOWED_ORIGINS`                                                     | Plain variables                    | Production runtime URL and CORS settings.                                                |
| `PROD_API_IMAGE`, `PROD_API_IMAGE_VERSION`                                                                           | Plain variables                    | Candidate image and matching `LTS-X.Y.Z` version.                                        |
| `PROD_VAULT_PASSWORD`, `PROD_VAULT_YML`, `PROD_TARGET_SSH_KEY`, `PROD_BASTION_SSH_KEY`                               | Secrets/file variables             | Production vault and SSH material; never print or commit.                                |
| `GITLAB_IMAGE`, `GITLAB_REGISTRY`, `GITLAB_REGISTRY_USER`, `GITLAB_REGISTRY_PASSWORD`, `GHCR_TOKEN`, `GHCR_USERNAME` | Plain/secret registry variables    | GHCR publication and GitLab mirror credentials.                                          |
| `TRACKING_REPO_URL`, `TRACKING_REPOSITORY`, `TRACKING_REF`, `TRACKING_CLONE_USERNAME`, `TRACKING_CLONE_TOKEN`        | Plain/secret variables             | Optional private tracking checkout; ref defaults to `main`.                              |
| `DEPLOY_FORCE`, `DEPLOYMENT_SHA`                                                                                     | Plain variables                    | Force defaults to `false`; optional provenance, while state records the resolved digest. |
| `CD_DATABASE_URL`, `ACCEPTANCE_BASE_URL`, `ACCEPTANCE_RETRIES`, `ACCEPTANCE_RETRY_DELAY`, `ACCEPTANCE_TIMEOUT`       | Secret/plain variables             | CD migration and acceptance checks; database URL is secret.                              |
| `SONAR_HOST_URL`, `SONAR_TOKEN`                                                                                      | Plain/secret variables             | SonarQube endpoint and masked token.                                                     |
| `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `ADMIN_USERNAME`, `ADMIN_FULL_NAME`    | Plain/secret application variables | `scripts/create-admin.js`; service-role key and admin password are secrets.              |

All production GitHub variables are configured, including URL/CORS values and
the current API LTS image/version. Production vault and SSH values remain
provider secrets. GitLab jobs currently deploy only development.

### Image tags

Git tags are `vX.Y.Z` only. Docker tags published from that tag are:

| Tag             | Format                  | Example     | Mutability |
| --------------- | ----------------------- | ----------- | ---------- |
| SemVer (Lab 4)  | `DEV-MAJOR.MINOR.PATCH` | `DEV-2.0.0` | Immutable  |
| Backward compat | `vMAJOR.MINOR.PATCH`    | `v2.0.0`    | Immutable  |
| Latest alias    | `latest`                | `latest`    | Mutable    |
| Production      | `LTS-MAJOR.MINOR.PATCH` | `LTS-3.1.0` | Immutable  |

`LTS-X.Y.Z` is not a git tag. The `promote` job creates it after acceptance passes on `main`.

The version is computed at pipeline runtime from `$CI_COMMIT_TAG` (primary) or `package.json` (fallback). If both exist and disagree, the pipeline fails — this prevents tag/package drift.

### Releasing a new version

```bash
# From develop, create the release branch
git checkout develop && git pull
git checkout -b release/v2.0.0

# Bump package.json version (0.1.0 → 2.0.0) in both api and client
# ... edit package.json ...

# Commit, push branch
git add package.json
git commit -m "chore(release): v2.0.0"
git push origin release/v2.0.0

# Create and push the release tag
git tag v2.0.0
git push origin v2.0.0
# → Pipeline runs → DEV-2.0.0 published

# Merge release branch to main
git checkout main
git merge --no-ff release/v2.0.0
git push origin main
```

### Versioning policy

Qatu uses **Semantic Versioning 2.0.0**:

- **MAJOR** — breaking changes (API contract, DB schema, deployment topology)
- **MINOR** — new features, backward compatible
- **PATCH** — bug fixes, backward compatible

**v2.0.0 (current)** — major bump from v0.1.0 because:

- ADR-012 changed session storage (Bearer tokens → HttpOnly cookies)
- ADR-018 introduced three-network isolation (front-end/back-end/qatu-net)
- ADR-019 changed image URL strategy (raw path → resolved URL)
- ADR-020 changed database topology (single Postgres, two schema owners)

See `Architecture/DevOps` (wiki) for the full versioning policy.

## Available Scripts

Check the `Makefile` for available commands by running:

```bash
make help
```

### Authentication

Session uses **HttpOnly cookies** (see `ADR-012`). The client stores no token in `localStorage`/`sessionStorage`.

Register/Login responses set `access_token`, `refresh_token`, `csrf_token` cookies automatically. Subsequent authenticated requests must use `credentials: 'include'` (or `same-origin` in the browser default).

**CSRF:** all state-changing requests (`POST`, `PATCH`, `DELETE`) MUST include `X-CSRF-Token` header matching the `csrf_token` cookie. Only an explicit allowlist of auth endpoints is exempt: `/v1/auth/register`, `/v1/auth/login`, `/v1/auth/refresh`, `/v1/auth/logout`, `/v1/auth/oauth/exchange`, `/v1/auth/forgot-password`, `/v1/auth/recovery/exchange`. `POST /v1/auth/reset-password` **requires** the header.

**Refresh:** on `401` with `error.code === 'REFRESH_REQUIRED'`, call `POST /v1/auth/refresh` (no CSRF header required) and retry the original request.

#### Password Recovery (ADR-022 / SP-35)

Recovery is fully backend-mediated — the frontend never holds Supabase
recovery tokens in local/session storage.

| Method | Endpoint                     | Auth / CSRF                         | Purpose                                                                    |
| ------ | ---------------------------- | ----------------------------------- | -------------------------------------------------------------------------- |
| POST   | `/v1/auth/forgot-password`   | None (dedicated 5 req/15 min limit) | Request a recovery email. Always `200`, whether the account exists or not. |
| POST   | `/v1/auth/recovery/exchange` | None                                | Verify `token_hash` server-side and open a scoped recovery session.        |
| POST   | `/v1/auth/reset-password`    | Recovery session + `X-CSRF-Token`   | Set the new password and invalidate the recovery session.                  |

Flow:

1. `forgot-password` calls `supabase.auth.resetPasswordForEmail(email, { redirectTo: "${FRONTEND_URL}/reset-password" })`. The redirect comes only from server config; user input can never override it.
2. Supabase emails a link to the SPA. The SPA posts `{ token_hash, type: 'recovery' }` to `recovery/exchange`.
3. The backend verifies it with `supabase.auth.verifyOtp({ token_hash, type: 'recovery' })`. Invalid, expired, or replayed credentials return `401 INVALID_OR_EXPIRED_RECOVERY_TOKEN`.
4. The exchange sets the normal HttpOnly session cookies plus `recovery_mode=1` (HttpOnly, SameSite=Strict, Path=/, Secure in production). While that cookie is present, every authenticated endpoint except `POST /v1/auth/reset-password` returns `403 RECOVERY_SESSION_RESTRICTED`.
5. `reset-password` validates the new password with the domain `Password` value object, updates it via `supabase.auth.admin.updateUserById()`, records `password_reset.completed`, and clears **all four** cookies (`access_token`, `refresh_token`, `csrf_token`, `recovery_mode`). The user must sign in again with the new password.

`FRONTEND_URL` is mandatory configuration for this flow: it must be the exact
browser origin of the environment (dev and production use separate Supabase
projects and separate allowlists). Add `${FRONTEND_URL}/reset-password` to the
Supabase **Redirect URLs** allowlist — wildcards and arbitrary redirect
parameters are prohibited. Recovery links, tokens, cookies, and passwords are
never logged.

#### SameSite=Strict deployment requirement

The session cookies use `SameSite=Strict`. This requires the frontend and API to share the **same site** (same eTLD+1, e.g. `qatu.app` + `api.qatu.app`).

**Valid deployments:**

- `qatu.com` (FE) + `api.qatu.com` (BE) → same-site
- `qatu.app` (FE) + `qatu.app/api` (BE, reverse proxy) → same-origin
- Local dev (`localhost:5173` + `localhost:3000`) → same-site

**Invalid deployments (cookies will silently not be sent):**

- `qatu.vercel.app` (FE) + `qatu-api.onrender.com` (BE) → cross-site

If a cross-site deployment is ever required, change `sameSite` to `'none'` in `src/infrastructure/auth/cookieHelper.js` (requires HTTPS + `secure: true`). The CSRF double-submit pattern already covers CSRF defense, so the switch is safe — no additional code changes needed.

## Database Migrations

Migrations are managed with Sequelize CLI. The configuration is in `.sequelizerc` and `src/infrastructure/config/sequelize.config.js`.

### Commands

| Command                    | Description                  |
| -------------------------- | ---------------------------- |
| `pnpm db:migrate`          | Apply all pending migrations |
| `pnpm db:migrate:undo`     | Rollback the last migration  |
| `pnpm db:migrate:undo:all` | Rollback all migrations      |
| `pnpm db:migrate:status`   | Show migration status        |
| `pnpm db:seed`             | Apply all seeders            |
| `pnpm db:seed:undo`        | Rollback all seeders         |

The same commands are available via the `Makefile`:

```bash
make db-migrate
make db-migrate-undo
make db-migrate-undo-all
make db-migrate-status
make db-seed
make db-seed-undo
```

### Workflow

1. Ensure PostgreSQL is running (`make docker-up`).
2. Configure `DATABASE_URL` in `.env`.
3. Run `make db-migrate` to apply all migrations.
4. Run `make db-seed` to populate roles, categories, and the admin user.
5. To reset the database, run `make db-migrate-undo-all && make db-migrate && make db-seed`.

See `.docs/MIGRATIONS.md` for detailed guidance.

## API Documentation

The REST API contract is defined using **OpenAPI 3.1.0** and served interactively via Swagger UI:

- **Swagger UI:** `http://localhost:3000/api-docs` (when development server is running)
- **OpenAPI JSON:** `http://localhost:3000/api-docs/openapi.json`
- **Developer Guide:** [OpenAPI Developer Guide](src/presentation/docs/README.md) and [Contract Overview](.docs/OPENAPI.md)

### API timestamp time zones

PostgreSQL stores and queries timestamp instants in UTC. Send `X-Timezone` with an IANA zone (for example `America/Bogota`) to receive timestamp fields—including nested resource fields and `meta.timestamp`—as RFC-3339 / ISO-8601 strings with that zone's active offset (`-05:00` for Bogotá, or `Z` for UTC). The serialized offset does not change the stored instant. Responses include `X-Resolved-Timezone` and `X-Resolved-Locale`; invalid or missing values safely fall back to UTC and English.

See [.docs/TIME-ZONE-HANDLING.md](.docs/TIME-ZONE-HANDLING.md) for resolution details and examples.

### Ratings

Authenticated buyer-only accounts can rate a product or seller after an order
containing the target has been delivered. Sellers and administrators are
forbidden from submitting ratings. Each buyer can rate each product and each
seller only once. Ratings recalculate averages and trigger a notification to
the product owner or rated seller. See the [Ratings Guide](.docs/RATINGS.md)
for eligibility rules and endpoint details.

### Catalog

| Method | Endpoint         | Auth | Description                                                                                                                                                    |
| ------ | ---------------- | ---- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| GET    | `/v1/products`   | None | Paginated list of published products. Supports filters (`search`, `category_id`, `min_price`, `max_price`, `seller_id`) and sorting (`sort_by`, `sort_order`). |
| GET    | `/v1/categories` | None | Paginated list of active categories, ordered by `position`. Use a category `id` as `category_id` to filter products.                                           |

### OpenAPI Commands

| Command                 | Makefile Target         | Description                                                  |
| ----------------------- | ----------------------- | ------------------------------------------------------------ |
| `pnpm openapi:bundle`   | `make openapi-bundle`   | Bundle modular specification into `dist/openapi.bundle.yaml` |
| `pnpm openapi:lint`     | `make openapi-lint`     | Lint specification with Redocly CLI and Spectral             |
| `pnpm openapi:validate` | `make openapi-validate` | Validate specification against OpenAPI 3.1 schemas           |
| `pnpm openapi:preview`  | `make openapi-preview`  | Live preview specification in browser using Redocly          |

## Documentation

Detailed documentation is available in the `.docs/` directory:

- [Audit Logging](.docs/AUDIT-LOGGING.md) — Dual sink architecture (PostgreSQL database + rotated/redacted JSONL file sink), transactional persistence, allowlisted events, privacy/redaction, and admin query endpoint (SP-30 / ADR-031).
- [Time Zone & Locale](.docs/TIME-ZONE-HANDLING.md) — Canonical UTC database storage, time-zone-offset API serialization, deterministic locale and IANA time-zone resolution, and client presentation coordination (SP-29 / ADR-030).
- [Containerization](.docs/CONTAINERIZATION.md) — Docker multi-stage build, compose topology (dev/prod/dev-tools), deployment modes, debugging, and CI/CD publishing.
- [Architecture](.docs/ARCHITECTURE.md) — Onion Architecture, layers, dependency rule, folder structure, cross-cutting concerns, and testing strategy.
- [Checkout and Messaging](.docs/CHECKOUT.md) — US-10 checkout transaction, transactional outbox, RabbitMQ topology, error codes, local setup, tests and performance baseline.
- [Ratings](.docs/RATINGS.md) — Buyer-only rating authorization, delivered-order eligibility, duplicate rules, average recalculation, notifications, and endpoints.
- [Migrations](.docs/MIGRATIONS.md) — Migration workflow, naming conventions, RLS policies, trigger ordering, and seeder guidelines.
- [OpenAPI Specification](.docs/OPENAPI.md) — OpenAPI 3.1 contract, Swagger UI, Redocly tooling, linting, and guide for adding endpoints.
- [Troubleshooting](.docs/TROUBLESHOOTING.md) — Common issues with Docker, pnpm, Node.js, PostgreSQL, RabbitMQ, Husky, ESLint, Vitest, and Migrations.
- [Git Rules](.docs/GIT_RULES.md) — Branching strategy (GitFlow), commit message convention (Conventional Commits), merge request guidelines, code review checklist, and remote configuration.
- [Supabase Setup](.docs/supabase/SETUP.md) — Step-by-step guide to configure Supabase for development using the free tier (local CLI or remote cloud).
- [Supabase Storage Setup](.docs/SUPABASE-STORAGE-SETUP.md) — Bucket configuration (`avatars`), RLS policies, CORS, and environment variables for profile avatar uploads (ADR-010).
- [Supabase Team Workflow](.docs/supabase/TEAM_WORKFLOW.md) — How to work with Supabase locally as a team, what to commit, and how to capture schema changes.

## License

MIT License
