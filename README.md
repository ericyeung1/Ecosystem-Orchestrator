# Ecosystem Shell (`ecosystem-shell`)

Unified Home Portal Dashboard, Ed25519 SSO Identity Issuer (`eco_session`), zero-dependency `<eco-app-switcher>` Web Component, and Owner Docker/Smoke/Backup Orchestration implementing `docs/ECOSYSTEM_CONTRACTS.md` (`v1.0.0`).

## Architecture

- **Backend**: Node.js 22 + Express 4 + built-in `node:sqlite` (WAL mode) + built-in `node:crypto` (`Ed25519` JWS + `scrypt` password hashing).
- **SSO Endpoints**:
  - `POST /auth/bootstrap` — atomic one-time owner password claim (locked permanently once claimed or when `ECOSYSTEM_OWNER_PASSWORD` is configured).
  - `POST /auth/login` — scrypt/timing-safe credential verification, rate-limited, issues `HttpOnly; SameSite=Lax` Ed25519 `eco_session` cookie.
  - `POST /auth/logout` & `GET /auth/logout` — revokes session in SQLite, clears `eco_session`, validates `returnTo` against exact origin allowlist.
  - `GET /auth/me` — CORS with credentials strictly for `ECOSYSTEM_SHELL_URL`, `TERMINAL_PUBLIC_URL`, and `STRATLAB_PUBLIC_URL`.
  - `GET /healthz` — returns `{ "service": "shell", "contractVersion": "1.0.0" }`.
- **App Switcher**: `GET /eco/app-switcher.js` — `< 15 KB` zero-dependency ES module using Shadow DOM and `--eco-*` tokens.
- **Home Portal PWA**: Responsive Web + Mobile PWA (`manifest.webmanifest`, self-hosted `Inter` font, `>= 44px` touch targets, fail-soft E5 summary cards for Terminal and StratLab-Pro, iOS Add-to-Home-Screen Web Push guidance).

## Quick Start (Local Development)

1. Generate an Ed25519 signing key pair (never commit private keys):
   ```bash
   openssl genpkey -algorithm ED25519 -out eco-private.pem
   openssl pkey -in eco-private.pem -pubout -out eco-public.pem
   ```
2. Copy `.env.example` to `.env` and populate `ECOSYSTEM_JWT_PRIVATE_KEY` and `ECOSYSTEM_JWT_PUBLIC_KEY`.
3. Install dependencies and run:
   ```bash
   npm install
   PORT=8088 npm run dev
   ```
4. Run contract tests, lint, build, and mock smoke checks:
   ```bash
   npm run lint
   npm test
   npm run build
   npm run smoke:mock
   ```

## Full Ecosystem Orchestration (Milestone M5)

Validate and start all four services (`ecosystem-shell`, `terminal`, `stratlab` + `stratlab-worker`, `literouter`):

```bash
docker compose -f docker-compose.ecosystem.yml config
docker compose -f docker-compose.ecosystem.yml up -d
```

- `literouter` inference (`:18440`) stays strictly internal on `ecosystem-net`.
- `literouter` admin (`127.0.0.1:18430`) is bound strictly to loopback and never proxied.

Run the live end-to-end smoke suite once all services are healthy:

```bash
node scripts/smoke-ecosystem.mjs
```

## Coordinated Backup & Restore

```bash
# Create checksummed backup bundle across all four service data directories
node scripts/backup-ecosystem.mjs backup \
  --out ./backups/daily \
  --shell-data ./data/shell \
  --terminal-data ../terminal/data \
  --stratlab-data ../StratLab-Pro/data \
  --literouter-data ../Literouter/data

# Verify SHA-256 digests in manifest.json
node scripts/backup-ecosystem.mjs verify --bundle ./backups/daily

# Dry-run or execute restore
node scripts/backup-ecosystem.mjs restore --bundle ./backups/daily --shell-data ./data/shell --dry-run
```
