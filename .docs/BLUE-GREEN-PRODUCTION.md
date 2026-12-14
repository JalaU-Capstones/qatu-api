# Production Blue/Green Release and Rollback

This API follows the shared Qatu Blue/Green model documented with the client.
The canonical API is always `qatu-api-blue`; `qatu-api-green` is a temporary
staging slot.

| Component                | Blue/Green role                                      | Network/port                            |
| ------------------------ | ---------------------------------------------------- | --------------------------------------- |
| `qatu-api-blue`          | Canonical production API; owns final traffic         | `5000:3000`, `qatu-net`, `qatu-backend` |
| `qatu-api-green`         | Temporary staging candidate; removed after promotion | `5001:3000`, `qatu-net`, `qatu-backend` |
| `qatu-client-blue/green` | Canonical or inactive SPA slot; no host port         | container port `8080`, `qatu-net`       |
| `qatu-lb`                | Active upstream routing                              | host `80`, `qatu-edge`, `qatu-net`      |

## Initial and upgrade deployments

On a fresh or cleared environment, deployment establishes `blue` directly,
starts the target on port `5000`, checks `/health`, writes active state, and
routes `qatu-lb` to `qatu-api-blue`. It also establishes a client baseline so
the frontend never remains routed to a missing container.

On an upgrade, the candidate is staged on `green`, health-checked, and briefly
receives LB traffic. Blue is then recreated with the exact candidate image,
validated again, and becomes canonical on port `5000`. The previous slot and
release remain in `previous-slot` and `previous-release.json`.

## Candidate image selection

`PROD_API_IMAGE` / `PROD_API_IMAGE_VERSION` (aliases `API_IMAGE` /
`API_IMAGE_VERSION`) identify the target candidate. If both are unset, CI/CD
queries GHCR and resolves the highest published `LTS-X.Y.Z` tag. Explicit
values must use `LTS-X.Y.Z`, agree with the image tag, and never use `latest`,
`DEV-*`, or `v*`.

Before staging, if the candidate version equals active Blue and
`DEPLOY_FORCE` is not `true`, the deployment fails with a redundant-candidate
message. Set `DEPLOY_FORCE=true` only when an explicit resource-consuming
redeploy/cutover is intended.

## Cutover, validation, and rollback

The deployment stages Green, checks container state and `/health`, switches LB
to the validated Green, recreates and verifies canonical Blue, switches LB back
to Blue, and removes Green. The production smoke suite then verifies API
`/health`, public product/category/cart behavior, frontend `/`, `/healthz`, and
`/config.js`, plus `RUN_SEEDS=false`.

Smoke execution runs on the production host with a 180-second overall bound and
configurable retries/timeouts. Any candidate validation or smoke failure
automatically restores `previous-release.json`, reapplies `qatu-lb`, and fails
the deployment job.

## Protected manual rollback

CLI:

```bash
export ROLLBACK_AUTHORIZED=true
export ROLLBACK_OPERATOR="incident-owner"
export ROLLBACK_REASON="INC-123: elevated API 5xx"
export TARGET_LTS_VERSION="" # optional LTS-X.Y.Z
bash -c '. ./scripts/load-env.sh && ansible-playbook \
  -i inventories/prod/hosts.yml playbooks/deploy-prod-api-rollback.yml \
  --vault-password-file ~/.vault-pass-qatu'
```

GitLab: run protected `rollback-prod` on `main` with `ROLLBACK_CONFIRM=ROLLBACK`,
`ROLLBACK_OPERATOR`, and `ROLLBACK_REASON`.

GitHub: run `Production Rollback` with `confirm_rollback=ROLLBACK`, `operator`,
`reason`, and optional `target_lts_version`.

Manual rollback is application-image rollback only; database migrations are not
automatically reversed.

## Troubleshooting

- `502 Bad Gateway`: inspect `qatu-lb`, active-slot metadata, Blue/Green
  containers, Docker DNS networks, and public DNS; verify
  `qatu-api-blue:3000` is running and `/health` succeeds.
- Smoke timeout: check the target host's public API/frontend reachability,
  DNS, gateway forwarding, Nginx, and container logs. Smoke defaults are
  bounded at 8 attempts, 3 seconds between attempts, 5-second curl calls, and
  a 180-second overall target-host timeout.
- Duplicate guard: explicitly verify active metadata or set `DEPLOY_FORCE=true`
  to intentionally redeploy the same version.
- Missing rollback state: restore `previous-slot` and
  `previous-release.json` or deploy a known-good pinned LTS; do not improvise
  database rollback.
