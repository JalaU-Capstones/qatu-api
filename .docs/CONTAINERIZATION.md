# API Containerization

The API uses Docker Compose for local development and production. Production
uses Supabase Cloud exclusively; the Supabase CLI and `host.docker.internal`
are local-development tools only.

## Network topology

| Network    | Services          | Purpose                                                 |
| ---------- | ----------------- | ------------------------------------------------------- |
| `back-end` | `api`, `rabbitmq` | Keeps the broker private from the client network.       |
| `qatu-net` | `api`, `client`   | Shared bridge; the API is reachable as `qatu-api:3000`. |

RabbitMQ is never attached to `qatu-net`. The database and Supabase Auth are
provided by Supabase, not by a PostgreSQL container in this Compose project.

## Development

Prerequisites: Docker Engine, Docker Compose v2, Node.js 26 and pnpm 11 when
running application commands outside Docker.

```bash
cp .env.example .env
# Configure DEPLOY_MODE=development and local Supabase CLI values in .env.
docker compose -f docker-compose.yml -f docker-compose.dev.yml up -d
curl -fsS http://localhost:3000/health
```

In development, the API container connects to a Supabase CLI instance on the
developer host. Linux Compose maps `host.docker.internal` to the Docker host
gateway. This setting is not used in production.

To include the optional pgAdmin tools:

```bash
docker compose \
  -f docker-compose.yml \
  -f docker-compose.dev.yml \
  -f docker-compose.dev-tools.yml up -d
```

## Production

Set `DEPLOY_MODE=production`, `NODE_ENV=production`, and provide:

- `DATABASE_URL`: Supabase Cloud PostgreSQL connection string with
  `sslmode=require`.
- `SUPABASE_URL`: `https://<project>.supabase.co`.
- `SUPABASE_STORAGE_PUBLIC_URL`: Cloud Storage public-object base URL.
- Supabase anon/service-role keys, `JWT_SECRET`, and RabbitMQ credentials.
- `FRONTEND_URL` and `ALLOWED_ORIGINS` for the deployed client origin(s).

Keep `PUBLIC_APP_URL` empty when returning direct Cloud Storage URLs. All
production secrets should come from the deployment secret store (Ansible Vault
in the supplied deployment), never from source control.

The API image starts migrations before serving requests. Check health and logs:

```bash
docker compose -f docker-compose.yml -f docker-compose.prod.yml ps
docker compose -f docker-compose.yml -f docker-compose.prod.yml logs --tail=100 api
curl -fsS http://localhost:5000/health
```

The production API compose publishes host port 5000 for the external ingress.
The client reverse-proxies browser requests at `/v1` to `qatu-api:3000` on the
shared `qatu-net`.

## Production Blue/Green deployment

The tracking deployment role creates `qatu-api-blue` and `qatu-api-green` on
`qatu-net`. It reads the active slot from
`/opt/qatu/api/blue-green-state/active-slot`. The target image is staged in
`qatu-api-green` on `5001:3000`, while `qatu-api-blue` remains live on
`5000:3000`. The candidate must report Docker `running healthy` and pass
`GET http://127.0.0.1:3000/health` plus optional reference seeding. `qatu-lb`
then temporarily routes to Green after `nginx -t` and reload. Old Blue is
removed, the exact validated image is recreated as Blue on `5000:3000`, and LB
is switched back to Blue. Green is removed after final health succeeds.

If `PROD_API_IMAGE` and `PROD_API_IMAGE_VERSION` are unset, the deployment
script queries GHCR, finds every `LTS-X.Y.Z` tag, semantically sorts it, and
uses the highest published tag. Explicit pin pairs must be exact and agree.

## Environment reference

See [`../.env.example`](../.env.example) for the complete variable template.

| Variable                    | Development                    | Production                                        |
| --------------------------- | ------------------------------ | ------------------------------------------------- |
| `DEPLOY_MODE`               | `development`                  | `production`                                      |
| `NODE_ENV`                  | `development`                  | `production`                                      |
| `DATABASE_URL`              | Local Supabase CLI database    | Supabase Cloud PostgreSQL URL (`sslmode=require`) |
| `SUPABASE_URL`              | Local Supabase URL             | `https://<project>.supabase.co`                   |
| `SUPABASE_ANON_KEY`         | Local project anon key         | Cloud project anon key                            |
| `SUPABASE_SERVICE_ROLE_KEY` | Local project service-role key | Cloud project service-role key                    |
| `JWT_SECRET`                | Local development secret       | Secret-store value                                |
| `RABBITMQ_URL`              | `amqp://...@rabbitmq:5672`     | Internal broker URL                               |
| `RABBITMQ_ENABLED`          | Usually `false`                | `true`                                            |
| `FRONTEND_URL`              | `http://localhost:5173`        | Public client origin                              |
| `ALLOWED_ORIGINS`           | Local client origin(s)         | Public client origin(s)                           |
| `PUBLIC_APP_URL`            | Empty                          | Empty for direct Cloud Storage URLs               |

## Troubleshooting

| Symptom                                  | Check                                                                                                             |
| ---------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| API cannot reach Supabase in development | Confirm the local Supabase CLI is running and `host.docker.internal` resolves inside the API container.           |
| API fails to start in production         | Check `docker logs qatu-api`; verify Cloud URL, database credentials, migrations, and health endpoint.            |
| Client requests return 502               | Confirm API and client share `qatu-net`; check `qatu-api:3000` resolution and API health.                         |
| RabbitMQ connection fails                | Check broker health and `RABBITMQ_URL`; keep RabbitMQ on `back-end` only.                                         |
| Compose reports a missing variable       | Compare the deployment environment with `.env.example`; do not fill production secrets with development defaults. |

## Image publishing

GitHub Actions publishes `ghcr.io/jalau-capstones/qatu-api` for version tags.
GitLab CI also publishes its project registry image. Public GHCR images can be
pulled without registry login. For details, see the repository workflows:
[`publish-image.yml`](../.github/workflows/publish-image.yml) and
[`ci.yml`](../.github/workflows/ci.yml).
