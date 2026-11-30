# Time Zone & Locale Architecture (SP-29 / ADR-030)

This document describes the canonical timestamp, time zone, and internationalization architecture of the Qatu API, aligned with Spike `SP-29` and Architecture Decision Record `ADR-030`.

---

## 1. Core Principles

The time zone architecture in Qatu API is designed to eliminate ambiguity, avoid distributed clock drift issues, and support multi-region audiences cleanly:

1. **UTC Storage, Time-Zone-Aware API Serialization**:
   - All temporal values stored in PostgreSQL database columns (`TIMESTAMPTZ`) are canonical UTC instants.
   - API response timestamps remain RFC-3339 / ISO-8601 instants, formatted with the resolved IANA zone's numeric UTC offset (for example `2026-11-29T13:35:12.365-05:00` for `America/Bogota`, or a `Z` suffix for UTC).
   - Formatting changes only the serialized representation. It does not change the stored instant, database query bounds, or mutation values.
2. **Presentation Formatting**:
   - The API uses native `Intl.DateTimeFormat` IANA rules to serialize recognized timestamp fields, including nested resources and response `meta.timestamp` values. Milliseconds are preserved and DST/half-hour offsets are applied for the instant's date.
   - Clients can use `X-Resolved-Timezone` to identify the offset context and may still apply locale-specific display formatting with their own libraries.
3. **Explicit Timezone Input Requirements**:
   - Any client payload providing an instant (such as scheduled publication times or filter bounds) must supply an explicit timezone offset (`+02:00`) or `Z`.
   - Timezone-naive strings (e.g., `2026-11-29 14:30:00`) are rejected at the validation layer with `400 VALIDATION_ERROR`.

---

## 2. Locale and Time Zone Resolution Hierarchy

When an API request is received, the platform determines the effective `locale` and `timeZone` for request contextual processing, internationalized error messages, or date-sensitive boundary calculations.

### 2.1 Resolution Hierarchy

```
       [ Incoming HTTP Request ]
                   │
                   ▼
  1. Authenticated User Profile Preference
     (e.g., user.profile.locale / user.profile.timezone)
                   │ (if absent or unauthenticated)
                   ▼
  2. Explicit Request Headers
     - X-Timezone (IANA identifier: e.g. "America/La_Paz")
     - X-Locale / Accept-Language (BCP 47 tag: e.g. "es-BO")
                   │ (if absent or invalid)
                   ▼
  3. Safe Deterministic Fallbacks
     - Locale:   "en"
     - Timezone: "UTC"
```

### 2.2 Error Resilience and Fallback Guarantees

- **No Failure on Malformed Headers**:
  If a client passes a malformed or unrecognized header (e.g., `X-Timezone: Bogus/Zone` or `Accept-Language: %%%`), the resolution middleware cleanly catches the error and transparently defaults to the fallback value (`UTC` or `en`).
- **IANA Validation**:
  Time zones are validated against the standard IANA time zone database supported by the Node.js `Intl` runtime (`Intl.DateTimeFormat(undefined, { timeZone })`).

---

## 3. Date Range and Day Boundary Calculations

For administrative reporting and time-based metrics where queries accept calendar date boundaries (`from`, `to` in `YYYY-MM-DD` format):

- The platform calculates calendar days in UTC unless the specific endpoint documentation explicitly specifies time-zone relative boundary filtering.
- For UTC-based calendar filtering:
  - `start_date`: `YYYY-MM-DDT00:00:00.000Z`
  - `end_date`: `(to + 1 day)T00:00:00.000Z`
  - Condition: `created_at >= start_date AND created_at < end_date`

---

## 4. Middleware & Utility Layer

The implementation resides in the domain and presentation layers to maintain clean architecture:

- **`src/domain/constants/timeZones.js`**:
  - Defines `DEFAULT_LOCALE = 'en'`.
  - Defines `DEFAULT_TIMEZONE = 'UTC'`.
  - Regular expressions for basic BCP 47 and IANA string sanity checking.
- **`src/domain/utils/dateTimeUtils.js`**:
  - `isValidIanaTimeZone(timeZone)`: Validates IANA timezone strings via Node's native `Intl` engine.
  - `isValidLocale(locale)`: Validates BCP 47 locale codes.
  - `resolveLocale(profileLocale, headerLocale)`: Deterministic locale fallback resolver.
  - `resolveTimeZone(profileTimeZone, headerTimeZone)`: Deterministic timezone fallback resolver.
  - `parseUtcInstant(dateString)`: Safely parses ISO-8601 strings and rejects naive formats.
  - `formatUtcIso(date)`: Formats Date objects or milliseconds into canonical ISO-8601 UTC strings.
  - `formatIsoWithTimeZone(instant, { timeZone })`: Serializes an instant as ISO-8601 with its effective IANA numeric offset.
- **`src/presentation/middleware/timeZoneMiddleware.js`**:
  - Express middleware mounted before response-producing middleware in `src/app.js`.
  - Inspects `req.user`, `X-Timezone`, `X-Locale`, and `Accept-Language`.
  - Attaches resolved `req.locale` and `req.timeZone`, echoes `X-Resolved-Locale` / `X-Resolved-Timezone`, and transforms timestamp-named JSON fields without rewriting ordinary strings.

---

## 5. Verification and Testing

Time zone behavior is verified by dedicated unit and integration tests:

- `src/domain/__tests__/dateTimeUtils.test.js`:
  - Unit tests for IANA validity checks, locale resolution, UTC ISO parsing, and naive string rejection.
- `src/presentation/middleware/__tests__/timeZoneMiddleware.test.js`:
  - Unit tests for request header resolution, user profile precedence, and fallback safety.
- `src/presentation/routes/__tests__/timeZone.integration.test.js`:
  - Integration test verifying nested resource and envelope timestamps use the requested offset, unrelated strings remain unchanged, and malformed headers fall back safely.
