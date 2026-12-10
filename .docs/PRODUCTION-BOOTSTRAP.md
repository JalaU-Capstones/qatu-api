# Production bootstrap

Production uses its own Supabase project. Do not point production at the Development project. Keep the URL, anon key, and service-role key in the production Ansible Vault. Do not commit them.

## What starts the schema

The API image runs `docker/entrypoint.sh` before it listens on port 3000. With `RUN_MIGRATIONS=true` (the default), that script runs `sequelize-cli db:migrate` and then starts the server. `RUN_SEEDS` stays `false`, so the container does not load sample users or products.

`GET /health` returns 200 only after that startup migration finishes.

## Reference data

The production inventory sets `seed_reference_data: true`. After the API is healthy, Ansible runs only these seeders inside the container:

- `20261010000023-seed-roles.js`
- `20261010000024-seed-categories.js`

Both use `ON CONFLICT DO NOTHING`. Sample products and the development admin seeder are not included. The development admin seeder also refuses to run when `NODE_ENV=production`.

## Supabase project

1. Create a new Supabase project for production.
2. In the production vault, set `vault_database_url`, `vault_supabase_url`, `vault_supabase_anon_key`, `vault_supabase_service_role_key`, and `vault_supabase_storage_public_url`.
3. Apply the SQL in `supabase/migrations/20261113120000_handle_new_user_trigger.sql` on that project. Sequelize does not install this trigger. It creates the profile and the buyer role when a new auth user is inserted.
4. Deploy with the production inventory. The API and client images must be `LTS-` tags. The inventory default is `LTS-3.1.0`.
5. Confirm `public.roles` contains `buyer`, `seller`, and `admin`, and that `public.products` is empty.

## First admin

From an API checkout, with the production values in the environment and never in the shell history file if you can avoid it:

```bash
SUPABASE_URL=... \
SUPABASE_SERVICE_ROLE_KEY=... \
ADMIN_EMAIL=... \
ADMIN_PASSWORD=... \
pnpm create-admin
```

The script creates the auth user, then calls `bootstrap_platform_admin`. That function saves the profile and grants `buyer` and `admin`. It does not print the password or the service-role key.

Run it after this migration is deployed. If the auth user already exists, run the same command again: it keeps the password and adds the missing admin role.
