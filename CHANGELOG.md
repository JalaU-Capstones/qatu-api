# Changelog

All notable changes to Qatu API will be documented in this file.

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
