# Changelog

All notable changes to Qatu API will be documented in this file.

## [Unreleased]

## v4.0.0 - 2026-12-15

### Added

- Added the backend-mediated password recovery flow with Supabase recovery
  email delivery and token-hash callback handling.

### Documentation

- Documented the recovery API contract, Swagger/OpenAPI references, local
  Supabase/Mailpit setup, and production Supabase URL, template, SMTP, and
  rate-limit configuration.
- Added wiki-ready ADR-022 and SP-35 release guidance for password recovery.

### Verification

- Expanded recovery unit, integration, contract, and end-to-end coverage,
  including local email capture and token replay/expiry protections.

## v3.4.2 - 2026-12-14

### CI/CD

- Added bounded production smoke retries and target-host smoke execution to
  prevent GitHub/GitLab deploy jobs from stalling.
- Added duplicate `green`/`blue` release guards, explicit `DEPLOY_FORCE`
  opt-in, cold-start Blue establishment, and development `NODE_ENV=development`.
- Documented the shared API/client Blue/Green release and rollback flow.
- Added explicit `LTS_RESYNC=true` promotion repair for stale matching release tags.

## v3.4.1 - 2026-12-14

### CI/CD

- Hardened production deployment image selection and SSH credential handling,
  and added authenticated tracking-repository access.
- Corrected Development API host and internal-port configuration.

### Fixes

- Added the `/v1/health` endpoint as an alias for `/health`.

## v3.4.0 - 2026-12-11

### CI/CD

- Integrated production Blue/Green deployment with the tracking Ansible role.
- Added candidate-slot health/readiness gating before atomic `qatu-lb` switching.
- Retained prior slot and `LTS-X.Y.Z` release metadata for fast rollback.
- Extended GitLab/GitHub CD parity through migration, acceptance, promotion,
  and production deployment stages without manual image publication.

### Fixes

- Fixed POSIX `sh`/`dash` compatibility in deployment scripts.

### Documentation

- Updated deployment strategy documentation, including Development and Blue/Green production flows.

## [3.3.0] - 2026-12-10

### CI/CD

- Recreate the Development API from `DEV-X.Y.Z` when an exact git tag `vX.Y.Z` is pushed.
- Gate that deploy on the in-container `/health` check. Branch pipelines and `DEV-*` or `LTS-*` git tags do not deploy.
- Keep production deployment as a manual Ansible run.

## [3.2.1] - 2026-12-10

### CI/CD

- Enforced tag-only container image publishing for exact `vX.Y.Z`, `DEV-X.Y.Z`, and `LTS-X.Y.Z` tags.
- Removed manual publish and workflow-dispatch image publication paths.
- Added strict sequential CI-to-CD gating so migration, acceptance, and promotion run only after complete CI success.
- Maintained Dual-CI parity between GitLab CI and GitHub Actions for jobs, triggers, and dependencies.

## v3.1.0 - 2026-12-06

### Reliability

- Isolated OAuth integration audit tests, hardened teardown, and serialized CI test execution to reduce shared-state failures.
- Addressed SonarQube quality findings and gated image publication on the quality check.

### CI/CD

- Restricted container image publication to release tags and validated that the tag version matches `package.json`.
- Run the Development migration gate before acceptance checks and LTS promotion.
- Made LTS promotion idempotent for a single-manifest index whose sole child matches the source digest, while preserving rejection of unrelated digest mismatches.

### Verification

- `CI=true pnpm test`: 2,471 passed, 11 skipped (2,482 total); 226 test files passed and 1 was skipped.
- `CI=true pnpm test:coverage`: passed with 97.78% statements, 98.12% lines, 98.65% functions, and 96.84% branches.
- `pnpm lint`, `pnpm format:check`, OpenAPI bundle/lint/validation, JavaScript and shell syntax checks passed.

### Container Images

- `ghcr.io/jalau-capstones/qatu-api:v3.1.0`, `DEV-3.1.0`, and `latest`
- `registry.gitlab.com/jala-university1/cohort-5/es.cssd-245.ga.t2.26.m2/sd/group-b/grupo-2/api:v3.1.0`, `DEV-3.1.0`, and `latest`

## v3.0.0 - 2026-11-30

### New Features

- Added product and seller ratings, including eligibility checks for delivered orders, duplicate prevention, automatic rating totals, and seller notifications.
- Added public, paginated product and seller ratings endpoints.
- Added locale and timezone support through `X-Locale` and `X-Timezone` headers, with a timezone query-parameter fallback and resolved-value response headers.
- Added structured request logging with context correlation.

### Fixes

- Added locale and timezone headers to CORS configuration so browser clients can call ratings endpoints.
- Allowed the optional `timezone` query parameter on `GET /v1/cart`.
- Preserved timezone query parameters during request schema validation.

### Infrastructure

- Updated OpenAPI documentation with the locale/timezone behavior and query fallback.
- Invalid locale and timezone values fall back gracefully instead of rejecting requests.

### Verification

- API tests: 2,460 passed, 11 skipped.
- `pnpm lint` and `pnpm format:check` passed.
- OpenAPI bundle, lint, and validation passed.
- Node syntax checks passed for the API entry points and environment configuration.

### Container Images

The GitHub workflow published the GHCR images for `linux/amd64` and `linux/arm64`. The locally built GitLab images are `linux/amd64` only because the local Buildx builder did not support ARM emulation.

- `ghcr.io/jalau-capstones/qatu-api:v3.0.0`
- `ghcr.io/jalau-capstones/qatu-api:DEV-3.0.0`
- `ghcr.io/jalau-capstones/qatu-api:latest`
- `registry.gitlab.com/jala-university1/cohort-5/es.cssd-245.ga.t2.26.m2/sd/group-b/grupo-2/api:v3.0.0`
- `registry.gitlab.com/jala-university1/cohort-5/es.cssd-245.ga.t2.26.m2/sd/group-b/grupo-2/api:latest`
