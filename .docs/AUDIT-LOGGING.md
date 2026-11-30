# Audit Logging System (SP-30 / ADR-031)

This document describes the design, architecture, and operational model of the Qatu API audit logging system implemented per Spike `SP-30` and Architecture Decision Record `ADR-031`.

---

## 1. Overview & Dual Sink Architecture

The audit logging subsystem captures security, administrative, account, and business state mutations across the platform. To balance fast, relational administrative querying with resilient, tamper-evident archival, audit events are dispatched to a **dual sink**:

1. **Relational Database (`audit_logs` table)**:
   - Primary operational query store accessed via the administrative API.
   - Provides indexed filtering on `user_id`, `event_type`, `outcome`, and timestamp ranges (`created_at`).
   - Supports transactional persistence.
2. **Structured JSONL File Sink (`logs/audit.jsonl`)**:
   - Rotatable, append-only, line-delimited JSON stream.
   - Destination for automated ingestion into external log aggregators (e.g., SIEM, Elasticsearch, CloudWatch).
   - Sanitized and redacted prior to serialization.

```
       [ Request / Use Case / Admin Action ]
                         │
                         ▼
             [ RecordAuditEventUseCase ]
                         │
        ┌────────────────┴────────────────┐
        ▼                                 ▼
[ AuditLogRepository ]           [ AuditFileSink ]
 (PostgreSQL audit_logs)      (Rotatable logs/audit.jsonl)
```

---

## 2. Transactional Integrity & Resilience

The dual-sink design ensures strong consistency for database records while guaranteeing business transaction safety:

- **Database Sink (Transactional Write)**:
  - Participates directly in the active database transaction when mutations occur.
  - If a core business transaction rolls back, the corresponding pending audit record rolls back with it, preventing phantom audit entries for aborted actions.
  - If recording an audit log fails within a required transaction, the business transaction rolls back to preserve audit integrity.
- **JSONL File Sink (Non-blocking / Post-Commit)**:
  - File sink writes execute post-commit (or asynchronously outside critical database transaction locks).
  - File write errors (e.g., disk full, permission errors, I/O timeouts) are safely caught and logged via the system logger (`logger.error`), but **never bubble up to crash or abort committed business operations**.

---

## 3. Event Catalog & Noise Exclusion

To maintain high signal-to-noise ratio and prevent storage exhaustion, the audit system enforces an explicit event allowlist and excludes routine read traffic.

### 3.1 Allowlisted Event Categories & Types

| Event Category     | Event Type                | Description                                                                                     |
| :----------------- | :------------------------ | :---------------------------------------------------------------------------------------------- |
| **Authentication** | `security.authentication` | Login attempts (`auth.login`), logouts (`auth.logout`), password changes, MFA challenges.       |
| **Authorization**  | `security.authorization`  | Role escalation, permissions modification, unauthorized access attempts.                        |
| **Account**        | `security.account`        | Account registration, profile updates, account status changes (suspend, activate).              |
| **Business State** | `business.state`          | State transitions for orders (e.g., confirmed, shipped, cancelled), refund issuances, disputes. |
| **Admin Mutation** | `admin.mutation`          | Category creation/updates, seller application approval/rejection, store suspensions.            |
| **Admin Export**   | `admin.export`            | Bulk data downloads or report exports executed by administrators.                               |

### 3.2 Platform Mutation Coverage

The shared `auditEventMiddleware` records allowlisted API mutations after successful controller execution. It covers buyer registration and profile/avatar changes; seller application submission and review; category mutations; product lifecycle and image changes; OAuth exchange and session refresh; and administrative report requests. Checkout and order-status events are recorded from their use cases inside the existing database transaction, so audit rows roll back with failed order operations.

The middleware never copies request bodies into audit metadata. It records only the route, method, result status, and allowlisted status transition. Authentication login/logout events remain recorded by the authentication controller. Audit event actions are registered in `src/domain/constants/auditLogEvents.js`; event-type constraint values are unchanged.

### 3.3 Noise Exclusion

The following high-frequency and low-risk interactions are explicitly excluded from the audit log:

- Application health checks (`/health`, `/ready`)
- System and performance metrics endpoints (`/metrics`)
- Static assets and public catalog read operations (`GET /v1/products`, `GET /v1/categories`)
- Unauthenticated read requests

---

## 4. Privacy, Sanitization & Redaction

Audit logs must adhere to privacy regulations and zero-trust logging practices. Under no circumstances are credentials, access tokens, or sensitive financial data stored in plain text.

### 4.1 Automated Redaction Rules

Before writing to either the database sink or the JSONL file sink, all metadata payloads pass through `auditSanitizer`.

- **Redacted Field Patterns**:
  Keys matching regex patterns such as `password`, `token`, `secret`, `authorization`, `cookie`, `session_token`, `refresh_token`, `card_number`, `cvv`, and `private_key` have their values replaced with `"[REDACTED]"`.
- **Bearer Token Sanitization**:
  Any string containing `Bearer <token>` is sanitized to `Bearer [REDACTED]`.
- **IP Address and Network Identifiers**:
  Client IP addresses and full user agent strings are not persisted in audit event metadata or JSONL sinks unless explicitly masked or mandated by high-assurance compliance requirements.

---

## 5. Admin Audit Log Query API

Audit events can be inspected by authorized system administrators via a dedicated endpoint.

### 5.1 Endpoint Specification

```http
GET /v1/admin/audit-logs
```

- **Authentication & Authorization**:
  - Requires a valid session or authentication token.
  - Restricted strictly to users with the `admin` role.
  - Anonymous callers receive `401 Unauthorized`.
  - Authenticated callers without the `admin` role receive `403 Forbidden`.

### 5.2 Query Parameters

| Parameter    | Type     | Required | Description                                                         |
| :----------- | :------- | :------- | :------------------------------------------------------------------ |
| `page`       | Integer  | No       | Page number (default: `1`, min: `1`).                               |
| `limit`      | Integer  | No       | Items per page (default: `20`, min: `1`, max: `100`).               |
| `event_type` | String   | No       | Filter by allowlisted event type (e.g., `security.authentication`). |
| `user_id`    | UUID     | No       | Filter by target or actor user ID.                                  |
| `from`       | ISO-8601 | No       | Lower bound for timestamp (`created_at >= from`).                   |
| `to`         | ISO-8601 | No       | Upper bound for timestamp (`created_at <= to`).                     |

### 5.3 Response Envelope

```json
{
  "data": [
    {
      "id": "c1f7b0a1-4235-4916-95f8-b3d5c907b39a",
      "user_id": "8f8b3df9-c5fe-4f18-bb9e-4a6c406b29d1",
      "event_type": "admin.mutation",
      "action": "seller_application.approve",
      "outcome": "success",
      "entity_type": "seller_application",
      "entity_id": "2d8f99e0-1c0b-4cf7-827b-fb3e95079a4e",
      "metadata": {
        "reason": "Business documentation verified"
      },
      "request_id": "req-98fbc184-e9ca-4cb7-86f3-11b2cb048cfa",
      "created_at": "2026-11-29T09:32:00.000-05:00"
    }
  ],
  "meta": {
    "page": 1,
    "limit": 20,
    "total": 1,
    "total_pages": 1,
    "timestamp": "2026-11-29T09:35:10.123-05:00"
  }
}
```

The record above illustrates the `America/Bogota` representation. Database `created_at` values remain canonical UTC; the API serializer applies the request's resolved time zone to audit-record timestamps and `meta.timestamp`.

---

## 6. Verification and Testing

Audit logging functionality is verified by both unit and integration test suites:

- **Unit Tests**:
  - `src/domain/__tests__/auditSanitizer.test.js`: Verifies redaction of tokens, passwords, card numbers, and nested objects.
  - `src/domain/__tests__/AuditEvent.test.js`: Verifies event entity validation and allowlist enforcement.
  - `src/application/use-cases/__tests__/RecordAuditEventUseCase.test.js`: Verifies repository execution and file-sink fault tolerance.
  - `src/infrastructure/logging/__tests__/AuditFileSink.test.js`: Verifies line-delimited JSONL serialization and directory handling.
- **Integration Tests**:
  - `src/infrastructure/persistence/repositories/__tests__/AuditLogRepository.integration.test.js`: Verifies database writes, filtering, and pagination against PostgreSQL.
  - `src/presentation/routes/__tests__/adminAuditLogRoutes.integration.test.js`: Verifies RBAC (`401`, `403`), query parameter validation (`400`), and `200` envelope structure.
