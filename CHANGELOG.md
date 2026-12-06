# Changelog

All notable changes to Qatu API will be documented in this file.

## v3.2.0 - 2026-12-06

### New Features

- Added a one-time production admin bootstrap (`pnpm create-admin`) that creates
  the first admin without seeding sample users or products.

### Fixes

- Assign the admin role through `bootstrap_platform_admin`. The first insert
  into `user_roles` was blocked by RLS, so the auth user was created without
  the admin role. Re-running the script with the same email adds the missing
  role and does not change the password.

### CI/CD

- Publish Docker tags `vX.Y.Z`, `DEV-X.Y.Z`, and `latest` from a git tag
  `vX.Y.Z`. `LTS-X.Y.Z` is created after acceptance on `main`. Production
  SSH deploy stays a manual Ansible run.

### Container Images

- `ghcr.io/jalau-capstones/qatu-api:v3.2.0`, `DEV-3.2.0`, and `latest`
- `registry.gitlab.com/jala-university1/cohort-5/es.cssd-245.ga.t2.26.m2/sd/group-b/grupo-2/api:v3.2.0`, `DEV-3.2.0`, and `latest`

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
