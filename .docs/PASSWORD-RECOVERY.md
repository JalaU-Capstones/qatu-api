# Password recovery delivery runbook (ADR-022 / SP-35)

This runbook is the source of truth for the Q'atu password-recovery email
delivery path. It covers the local Supabase CLI project, Supabase Cloud, the
token-hash email contract, and the verification commands.

## Contract and security boundary

The API owns the recovery flow:

1. `POST /v1/auth/forgot-password` calls
   `supabase.auth.resetPasswordForEmail(email, { redirectTo })`. `redirectTo`
   is derived only from the API's `FRONTEND_URL`.
2. The recovery template sends the one-time `{{ .TokenHash }}` to the exact
   SPA route `${FRONTEND_URL}/reset-password` as
   `?token_hash={{ .TokenHash }}&type=recovery`.
3. `ResetPasswordViewModel` reads `token_hash` and `type` from either the query
   string or hash fragment, removes the credential from the address bar, and
   posts it once to `POST /v1/auth/recovery/exchange`.
4. The API verifies it with `verifyOtp({ token_hash, type: 'recovery' })`, opens
   a scoped recovery session, and allows only `POST /v1/auth/reset-password`.
5. A successful reset invalidates the recovery session and all four cookies.

Never use `{{ .ConfirmationURL }}` for this Q'atu flow: it normally performs
Supabase's browser redirect/fragment flow and does not produce the direct
`token_hash` callback consumed by the API contract. Never use `{{ .Token }}`,
log a token, or place a recovery credential in source control.

## Local / development setup

The committed [`supabase/config.toml`](../supabase/config.toml) has the
development settings required by this flow:

- `auth.site_url = "http://localhost:5173"`
- exact `auth.additional_redirect_urls` entry
  `http://localhost:5173/reset-password`
- `[local_smtp] enabled = true`, with the Mailpit/Inbucket UI on port `54324`
- `[auth.email.template.recovery]` pointing to
  `supabase/templates/recovery.html`
- a short local `auth.email.max_frequency` suitable for repeat testing

Run the stack in this order:

```bash
# Terminal 1: Supabase Auth, Postgres, Studio and Inbucket
cd qatu-api
npx supabase start
npx supabase status

# Terminal 2: API
cp .env.example .env                 # never commit .env
# Confirm FRONTEND_URL=http://localhost:5173 and local Supabase keys.
pnpm dev

# Terminal 3: client
cd ../qatu-client
pnpm dev
```

Open `http://localhost:54324` to inspect captured messages (the current Supabase
CLI labels this service Mailpit; older CLI releases label it Inbucket). The
local SMTP service captures mail; it does not send internet email. The Supabase API is on
`http://localhost:54321`, the local database is on `54322`, and Studio is on
`54323`. If the ports are unavailable, stop the conflicting service or run
`npx supabase stop` before restarting.

To verify one request without exposing an account decision:

```bash
curl -sS -X POST http://localhost:3000/v1/auth/forgot-password \
  -H 'content-type: application/json' \
  --data '{"email":"buyer@example.com"}'
```

The response is always `200` with the generic acknowledgement. In Inbucket,
open the matching mailbox and confirm that the link target has this shape:

```text
http://localhost:5173/reset-password?token_hash=<one-time-value>&type=recovery
```

Clicking the link must show the verifying state briefly, then the new-password
form. The URL must be scrubbed to `/reset-password` before the exchange request
finishes. A link can be used only once.

### Local E2E checks

Run the API tests from `qatu-api` and the client E2E scripts from `qatu-client`
with the API and Supabase running:

```bash
cd qatu-api
pnpm test

cd ../qatu-client
pnpm test:e2e:recovery
pnpm test:e2e:auth
```

The recovery script runs the anti-enumeration, malformed callback, expired or
replayed token, CSRF, scoped-session, reset, and cookie-invalidation controls.
Controls that consume a credential require a fresh token hash copied privately
from the captured Inbucket message; pass it through an environment variable and
never paste it into a command history that is shared or committed:

```bash
E2E_RECOVERY_TOKEN_HASH='<fresh-value>' \
E2E_RECOVERY_EMAIL='buyer@example.com' \
E2E_RECOVERY_NEW_PASSWORD='NewStrongPassword456!' \
pnpm test:e2e:recovery
```

Use a different test account or fresh message for every run because recovery
credentials are single-use. The script must never print the value.

## Production / Supabase Cloud checklist

Complete this checklist for each environment. Do not use wildcard redirect
URLs.

### 1. Authentication → URL Configuration

Set:

- **Site URL:** the canonical public client origin, for example
  `https://app.example.com`
- **Redirect URLs:** the exact route
  `https://app.example.com/reset-password`

Also keep the exact OAuth callback URL required by the client. The production
API's `FRONTEND_URL` must be the same origin used in this checklist. Do not put
`/reset-password` in `FRONTEND_URL`; the API appends that path.

### 2. Authentication → Email Templates → Reset Password

Replace the default template link that uses `{{ .ConfirmationURL }}` with this
token-hash link:

```html
<h2>Restablece tu contraseña</h2>
<p>Recibimos una solicitud para crear una contraseña nueva para tu cuenta.</p>
<p>
  <a href="{{ .SiteURL }}/reset-password?token_hash={{ .TokenHash }}&amp;type=recovery">
    Crear una contraseña nueva
  </a>
</p>
<p>Este enlace es de un solo uso. Si no solicitaste el cambio, ignora este mensaje.</p>
```

`{{ .TokenHash }}` is intentional. `{{ .Token }}` is an OTP and
`{{ .ConfirmationURL }}` is the standard Supabase verification redirect; neither
matches the server-side exchange contract above. Disable link tracking in the
mail provider because rewritten links can invalidate one-time credentials.

### 3. Authentication → SMTP Settings (Custom SMTP)

Supabase's built-in mailer is intended for limited testing: it is restricted to
authorized team addresses and rate-limited to about **2 emails per hour**.
Configure Custom SMTP for production and validate the sender domain with the
provider.

Use the provider's exact values in these Dashboard fields; the example values
show the required shape and must be replaced with deployment secrets:

| Dashboard field  | Production value                                               |
| ---------------- | -------------------------------------------------------------- |
| Host             | `smtp.example-provider.com`                                    |
| Port             | `587` with STARTTLS, or the provider's documented TLS port     |
| Username         | `${SMTP_USERNAME}` from the secret store                       |
| Password         | `${SMTP_PASSWORD}` from the secret store                       |
| Sender email     | `no-reply@example.com`, verified by the provider               |
| Sender name      | `Q'atu Marketplace`                                            |
| Minimum interval | `60` seconds (or the provider-approved recovery-mail interval) |

In the Auth email rate-limit settings, set the email-sent budget to a value
your provider and abuse policy support, retain a non-zero minimum interval, and
keep the forgot-password API limiter enabled. A higher SMTP quota does not make
it safe to remove application throttling. Test delivery, SPF/DKIM/DMARC,
bounces, and the exact `token_hash` URL before enabling the feature for real
users.

### 4. Secrets and operational rules

- Store SMTP credentials, Supabase service-role keys, JWT secrets, and API
  tokens in the deployment secret manager only.
- Never log or commit SMTP passwords, recovery links, token hashes, cookies, or
  user passwords. The E2E scripts intentionally mask or omit them.
- Use separate Supabase projects and SMTP credentials for development,
  staging, and production.
- After changing the template or URL allowlist, send a fresh test message;
  previously issued links may be expired or already consumed.

## Troubleshooting

| Symptom                           | Check                                                                                                                               |
| --------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| No local email                    | `npx supabase status`, Inbucket `:54324`, and `[local_smtp] enabled = true`.                                                        |
| Redirect rejected                 | `FRONTEND_URL`, `auth.site_url`, and the exact redirect URL must agree; no wildcard or trailing slash.                              |
| Form says invalid link            | Inspect the captured link shape; it must contain `token_hash` and `type=recovery`, not only `token` or `access_token`.              |
| First click works, second fails   | Expected: recovery credentials are single-use.                                                                                      |
| Cloud mail is delayed or rejected | Verify Custom SMTP credentials, sender authentication, rate limits, provider suppression/bounce status, and disabled link tracking. |

## Wiki-ready decision record

### ADR-022 — Backend-mediated password recovery

Q'atu uses a token-hash email link and a server-side exchange so Supabase
session tokens never enter browser storage or the URL after navigation. The
backend creates a short-lived, recovery-scoped cookie session, requires CSRF
for the password mutation, and clears the complete session after success.

### SP-35 — Supabase recovery delivery spike

The delivery decision is: local development uses Supabase CLI + Inbucket;
production uses Supabase Cloud URL allowlists, a custom recovery template with
`{{ .TokenHash }}`, and authenticated custom SMTP. The exact route contract is
`${FRONTEND_URL}/reset-password?token_hash=...&type=recovery`.
