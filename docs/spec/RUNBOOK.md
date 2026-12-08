# RUNBOOK (T10.2)

Operational procedures for the thin MVP. Update as deployment hardens.

## 0. MVP-1 quick run (evaluation build — no login, no payments)

```
cd backend
pip install -e ".[dev]"
$env:AI_LANG_AUTH_SECRET = "dev-secret"        # PowerShell
$env:DATABASE_URL = "sqlite:///./dev.db"
$env:ENABLE_DEV_LOGIN = "1"                    # activates MVP mode
python -m uvicorn app.main:app --reload
```
- All learner endpoints work with NO credentials: a shared TRIAL USER is
  auto-provisioned (unlimited access; no entitlement checks exist yet).
- The Android DEBUG build boots straight into onboarding (no login screen).
- Admin API: header `X-Admin-Password: Ailang-Admin-2026!` (bundled initial
  credential — valid ONLY while ENABLE_DEV_LOGIN=1; for production set
  ADMIN_PASSWORD or ADMIN_API_TOKEN and the bundled value stops working).
- Payments: none exist by design in phase 1 (OPEN-05/OPEN-11 pending).
- Production: do NOT set ENABLE_DEV_LOGIN; Google-only auth applies (invariant 16).

## 1. Local development

### Option A — SQLite (no Docker needed)
```
cd backend && pip install -e ".[dev]"
export AI_LANG_AUTH_SECRET=dev-secret
export DATABASE_URL=sqlite:///./dev.db     # schemas flatten automatically
uvicorn app.main:app --reload              # tables auto-created on first request
```
The emulator reaches this via 10.0.2.2:8000 (cleartext allowed ONLY in debug).

### Option B — Postgres (like CI/production)
```
docker compose up -d          # Postgres 16 + Redis 7
cd backend && pip install -e ".[dev]"
export DATABASE_URL=postgresql://app:app_dev_password@localhost:5432/ai_lang_app
alembic -c alembic.ini upgrade head
uvicorn app.main:app --reload
```
pytest (DB tests) requires a Postgres DATABASE_URL; SQLite runs the pure tests.

Android: open `android/` in Android Studio; gradle wrapper included (8.10.2);
`systemProp.java.net.preferIPv4Stack=true` is set for Iran networks.

## 2. Migrations
- Apply: `alembic -c alembic.ini upgrade head`
- Rollback one: `alembic -c alembic.ini downgrade -1`
- Migrations must stay reversible; CI proves up→down→up on every push.

## 3. Environment variables (secrets — set in secret manager, never in repo)
| Variable | Purpose |
|---|---|
| `DATABASE_URL` | Postgres connection |
| `AI_LANG_AUTH_SECRET` | HMAC session-token signing key |
| `ADMIN_API_TOKEN` | Admin API bearer token |
| `GOOGLE_OAUTH_AUDIENCE` | Google OAuth web client id (audience) |
| `AI_PROVIDER_API_KEY`, `AI_PROVIDER_BASE_URL` | AI provider (OPEN-06) |
| `MEDIA_ROOT` | TTS cache directory |
| `AI_LANG_PARAMS_PATH` | Optional parameters.yaml override |

## 4. Backups & restore
- Backup: nightly `pg_dump -Fc ai_lang_app > backup-$(date +%F).dump` + object-storage sync for `MEDIA_ROOT`.
- Test restores monthly: `pg_restore -d scratch backup.dump` + spot checks.
- Retention: 30 daily + 12 monthly snapshots (adjust with legal review, OPEN-12).

## 5. Flags & parameters
- Flags: `POST /admin/flags` (server-enforced; see DECISIONS invariant 13).
- Parameters: `GET/PUT /admin/parameters` — every change creates a versioned
  revision + audit entry; invalid config is rejected with 422.
- Emergency module kill: set flag off (e.g. `audio_module`) — API blocks with
  text fallback; jobs cancel.

## 6. Job/worker operations
- Failed jobs: `GET /admin/jobs` → `by_status.failed`; a failing job retries up
  to 3 attempts then stays `failed` — inspect, fix, re-enqueue with the SAME
  idempotency key (replay-safe).
- Cost watch: `cost_total` in the jobs dashboard; overrun cycle alerts surface
  via the evaluation events (engine `admin_alert`).

## 7. Incident: suspected token/key leak
1. Rotate `AI_LANG_AUTH_SECRET` (invalidates sessions) / provider key.
2. Audit: `GET /admin/audit-log`.
3. Never paste secrets into tickets/logs.

## 8. Pilot checklist (T10.3 — human-owned)
- [ ] TLS + domain live; rate limiting on (SEC-04)
- [ ] Admin MFA or strict token rotation (SEC-06)
- [ ] Privacy text reviewed (OPEN-12, legal)
- [ ] 50–200 learners recruited; feedback channel ready
- [ ] Control-group design for the adaptive-cycle hypothesis (PRD §18)
