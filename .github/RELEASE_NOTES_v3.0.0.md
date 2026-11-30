# Qatu API v3.0.0

Rating system, locale and timezone configuration, and structured logging.

## What's New

### Rating System

- Buyers can rate products and sellers after an order is delivered.
- Public endpoints provide paginated product and seller ratings.
- Eligibility checks prevent seller/admin ratings, self-rating, and duplicate ratings.
- Average rating and rating count are recalculated when a rating is submitted.
- Sellers are notified when they receive a new rating.

### Locale and Timezone

- Requests can supply `X-Locale` and `X-Timezone` headers.
- A timezone query parameter is available as a fallback.
- Resolved locale and timezone values are echoed in response headers.
- Invalid locale and timezone values fall back gracefully.

### Logging

- Structured request logging includes context for correlating activity.

## Fixes

- CORS preflight now allows and exposes locale/timezone headers.
- `GET /v1/cart` accepts an optional timezone query parameter.
- Request validation preserves timezone fallback parameters.

## Verification

- API tests: 2,460 passed, 11 skipped.
- `pnpm lint` and `pnpm format:check` passed.
- OpenAPI bundle, lint, and validation passed.
- Node syntax checks passed for the API entry points and environment configuration.

## Container Images

The GHCR workflow published `linux/amd64` and `linux/arm64` images. The manually built GitLab images are `linux/amd64` only; the local Buildx builder did not support ARM emulation.

```text
ghcr.io/jalau-capstones/qatu-api:v3.0.0
ghcr.io/jalau-capstones/qatu-api:DEV-3.0.0
ghcr.io/jalau-capstones/qatu-api:latest
registry.gitlab.com/jala-university1/cohort-5/es.cssd-245.ga.t2.26.m2/sd/group-b/grupo-2/api:v3.0.0
registry.gitlab.com/jala-university1/cohort-5/es.cssd-245.ga.t2.26.m2/sd/group-b/grupo-2/api:latest
```

See [CHANGELOG.md](../CHANGELOG.md) for the complete v3.0.0 summary.
