import { env } from '../config/env.js';

/**
 * Cookie names as defined by the OpenAPI contract
 * (`components/securitySchemes/cookieAuth.yaml`).
 * Do NOT change these names — the frontend and Swagger UI both depend on them.
 */
export const COOKIE_ACCESS_TOKEN = 'access_token';
export const COOKIE_REFRESH_TOKEN = 'refresh_token';
export const COOKIE_CSRF_TOKEN = 'csrf_token';
/**
 * Scopes the session to the password-recovery screen (ADR-022). While this
 * cookie is present, `authMiddleware` rejects every authenticated endpoint
 * except `POST /v1/auth/reset-password`.
 */
export const COOKIE_RECOVERY_MODE = 'recovery_mode';

/**
 * Max-Age in milliseconds. Matches the Supabase Auth TTLs (ADR-012):
 *  - access token: 1 hour
 *  - refresh token: 30 days
 *  - csrf token: 1 hour (rotated alongside the access token)
 */
export const ACCESS_TOKEN_TTL_MS = 60 * 60 * 1000; // 3_600_000
export const REFRESH_TOKEN_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 2_592_000_000
export const CSRF_TOKEN_TTL_MS = ACCESS_TOKEN_TTL_MS;

/**
 * Common cookie flags per ADR-012. `secure` is toggled by NODE_ENV to keep
 * local HTTP dev working (Secure cookies are rejected over HTTP).
 */
function baseCookieOptions() {
  return {
    secure: (process.env.NODE_ENV || env.NODE_ENV) === 'production',
    // SameSite=Strict requires the frontend and backend to share the same
    // site (eTLD+1) in production. This works today because:
    //   - Local dev: both on `localhost` (different ports are same-site)
    //   - Production: frontend and backend MUST be deployed under the same
    //     registrable domain (e.g. `qatu.app` + `api.qatu.app`, or a
    //     same-origin reverse proxy `qatu.app/api/*`).
    //
    // If deployment ever splits them across distinct sites (e.g. `qatu.vercel.app`
    // + `qatu-api.onrender.com`), change this to `sameSite: 'none'` — which
    // REQUIRES `secure: true` (HTTPS). The CSRF double-submit pattern
    // (csrfHelper + csrfMiddleware) already covers the CSRF defense even
    // when SameSite=None, so the switch is safe. Do NOT change to `'lax'`
    // without an ADR update — Lax blocks cookies on cross-site POSTs, which
    // would break cart/order mutations in a cross-site deployment.
    sameSite: 'strict',
    path: '/',
    // domain is intentionally NOT set — defaults to the current host.
    // See ADR-012 §"Decision scope and implementation".
  };
}

/**
 * Sets the three session cookies on the response.
 *
 * - `access_token`  → HttpOnly, 1h
 * - `refresh_token` → HttpOnly, 30d
 * - `csrf_token`    → NOT HttpOnly (the frontend must read it and echo it
 *                      in the `X-CSRF-Token` header on state-changing requests).
 *
 * @param {import('express').Response} res
 * @param {Object} session
 * @param {string} session.accessToken  Supabase JWT access token.
 * @param {string} session.refreshToken Supabase refresh token (UUID).
 * @param {string} session.csrfToken    Random hex (32 bytes) for double-submit CSRF.
 */
export function setSessionCookies(res, { accessToken, refreshToken, csrfToken }) {
  const base = baseCookieOptions();

  res.cookie(COOKIE_ACCESS_TOKEN, accessToken, {
    ...base,
    httpOnly: true,
    maxAge: ACCESS_TOKEN_TTL_MS,
  });

  res.cookie(COOKIE_REFRESH_TOKEN, refreshToken, {
    ...base,
    httpOnly: true,
    maxAge: REFRESH_TOKEN_TTL_MS,
  });

  res.cookie(COOKIE_CSRF_TOKEN, csrfToken, {
    ...base,
    httpOnly: false, // must be readable by the frontend
    maxAge: CSRF_TOKEN_TTL_MS,
  });
}

/**
 * Sets the short-lived `recovery_mode` marker cookie after a successful
 * recovery exchange. HttpOnly + SameSite=Strict + Path=/ (Secure in
 * production) so it cannot be read or forged by browser scripts.
 *
 * @param {import('express').Response} res
 */
export function setRecoveryModeCookie(res) {
  const base = baseCookieOptions();

  res.cookie(COOKIE_RECOVERY_MODE, '1', {
    ...base,
    httpOnly: true,
    maxAge: ACCESS_TOKEN_TTL_MS,
  });
}

/**
 * Clears the three session cookies and the recovery-mode marker (idempotent —
 * safe to call even when cookies are absent). Matches the
 * `Set-Cookie: <name>=; Max-Age=0` pattern documented in `paths/auth.yaml`.
 *
 * @param {import('express').Response} res
 */
export function clearSessionCookies(res) {
  const base = baseCookieOptions();

  res.clearCookie(COOKIE_ACCESS_TOKEN, { ...base, httpOnly: true });
  res.clearCookie(COOKIE_REFRESH_TOKEN, { ...base, httpOnly: true });
  res.clearCookie(COOKIE_CSRF_TOKEN, { ...base, httpOnly: false });
  res.clearCookie(COOKIE_RECOVERY_MODE, { ...base, httpOnly: true });
}

/**
 * Reads the access token from a request's cookies (HttpOnly cookie).
 * Returns `null` if the cookie is missing.
 *
 * @param {import('express').Request} req
 * @returns {string|null}
 */
export function getAccessTokenFromCookies(req) {
  return req?.cookies?.access_token || null;
}

/**
 * Reads the refresh token from a request's cookies.
 *
 * @param {import('express').Request} req
 * @returns {string|null}
 */
export function getRefreshTokenFromCookies(req) {
  return req?.cookies?.refresh_token || null;
}

/**
 * Reads the CSRF cookie value (readable by the browser; used for double-submit).
 *
 * @param {import('express').Request} req
 * @returns {string|null}
 */
export function getCsrfTokenFromCookies(req) {
  return req?.cookies?.csrf_token || null;
}

/**
 * Returns `true` when the request carries the `recovery_mode` marker cookie.
 *
 * @param {import('express').Request} req
 * @returns {boolean}
 */
export function isRecoveryModeSession(req) {
  const cookies = req?.cookies;
  if (!cookies || typeof cookies !== 'object') return false;
  // Literal access (not bracket notation) keeps the cookie name aligned with
  // COOKIE_RECOVERY_MODE while avoiding dynamic object-injection warnings.
  return cookies.recovery_mode === '1';
}
