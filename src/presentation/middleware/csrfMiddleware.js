import {
  getAccessTokenFromCookies,
  getCsrfTokenFromCookies,
} from '../../infrastructure/auth/cookieHelper.js';
import { verifyCsrfToken } from '../../infrastructure/auth/csrfHelper.js';

/**
 * Explicit CSRF allowlist. These are the only auth endpoints declared exempt in
 * `components/parameters/csrf-token.yaml`:
 *
 *   - POST /v1/auth/register
 *   - POST /v1/auth/login
 *   - POST /v1/auth/refresh
 *   - POST /v1/auth/logout
 *   - POST /v1/auth/oauth/exchange
 *   - POST /v1/auth/forgot-password
 *   - POST /v1/auth/recovery/exchange
 *
 * Everything else — including `POST /v1/auth/reset-password` — MUST present a
 * valid `X-CSRF-Token`. This is an exact-match allowlist on purpose: a prefix
 * exemption for `/v1/auth/` would silently leave future auth mutations
 * unprotected.
 */
const CSRF_EXEMPT_PATHS = new Set([
  '/v1/auth/register',
  '/v1/auth/login',
  '/v1/auth/refresh',
  '/v1/auth/logout',
  '/v1/auth/oauth/exchange',
  '/v1/auth/forgot-password',
  '/v1/auth/recovery/exchange',
]);

const MUTATING_METHODS = new Set(['POST', 'PATCH', 'PUT', 'DELETE']);

/**
 * Removes trailing slashes in a single linear pass. A regex such as `/\/+$/`
 * is safe in theory but is reported as a ReDoS hotspot by static analysis, so
 * this helper scans for the last non-slash index and slices once.
 *
 * @param {string} value
 * @returns {string}
 */
function trimTrailingSlashes(value) {
  let end = value.length;
  while (end > 0 && value.charCodeAt(end - 1) === 47 /* '/' */) {
    end -= 1;
  }
  return value.slice(0, end);
}

/**
 * Resolves the operational request path. Express exposes only the mount-relative
 * `req.path` inside routers, so `req.baseUrl` is prepended when needed.
 *
 * @param {import('express').Request} req
 * @returns {string}
 */
function resolveRequestPath(req) {
  const path = typeof req.path === 'string' ? req.path : '';
  if (path.startsWith('/v1/auth/')) return path;
  const baseUrl = typeof req.baseUrl === 'string' ? req.baseUrl : '';
  return trimTrailingSlashes(`${baseUrl}${path}`) || path;
}

/**
 * Express middleware enforcing the double-submit CSRF pattern.
 *
 * Skip logic (in order):
 *  1. Non-mutating method (GET/HEAD/OPTIONS) → skip
 *  2. Path in the explicit allowlist → skip (declared exempt per contract)
 *  3. No `access_token` cookie → skip (Bearer or unauthenticated request;
 *     neither can be CSRF'd because they require explicit headers/code)
 *
 * Enforce (only when ALL of the above are false):
 *  - `X-CSRF-Token` header MUST match the `csrf_token` cookie value
 *  - On mismatch or missing, respond with 403 INVALID_CSRF_TOKEN
 *
 * Mount this GLOBALLY in `app.js` after `cookieParser()` and before route
 * mounting. See API-35-08 for the wiring.
 *
 * @param {import('express').Request} req
 * @param {import('express').Response} res
 * @param {import('express').NextFunction} next
 */
export function csrfMiddleware(req, res, next) {
  // 1. Non-mutating methods are exempt.
  if (!MUTATING_METHODS.has(req.method)) return next();

  // 2. Only the explicitly allowlisted auth endpoints are exempt.
  if (CSRF_EXEMPT_PATHS.has(resolveRequestPath(req))) {
    return next();
  }

  // 3. Only enforce CSRF when the request is cookie-authenticated.
  //    (Bearer requests must include an explicit Authorization header,
  //    which cross-site attackers cannot set — no CSRF risk.)
  const accessToken = getAccessTokenFromCookies(req);
  if (!accessToken) return next();

  // Enforce double-submit.
  const headerValue = req.headers?.['x-csrf-token'];
  const cookieValue = getCsrfTokenFromCookies(req);

  if (!verifyCsrfToken(headerValue, cookieValue)) {
    return res.status(403).json({
      error: {
        code: 'INVALID_CSRF_TOKEN',
        message: 'CSRF token missing or invalid',
      },
      meta: { timestamp: new Date().toISOString() },
    });
  }

  return next();
}
