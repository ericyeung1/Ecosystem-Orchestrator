# Ecosystem Development Plan — Unified Shell (`ecosystem-shell`)

> **Target Repository:** `g:\My Drive\project\ecosystem-shell` (new repository)  
> **Role in Ecosystem:** Home Portal Dashboard, Ed25519 SSO Identity Issuer (`eco_session`), Zero-Dependency `<eco-app-switcher>` Web Component, Shared `--eco-*` Design Tokens, and Owner Docker/Smoke-Test/Backup Orchestration.  
> **Contract Reference:** `docs/ECOSYSTEM_CONTRACTS.md` (`v1.0.0`). **Do not modify `ECOSYSTEM_CONTRACTS.md`.** If you find a gap, record it in `docs/CONTRACT_CHANGE_REQUEST.md` and keep implementing the contract as written.

---

## 0. Isolated Agent & Pre-Flight Rules

1. **You cannot see or reach `terminal`, `StratLab-Pro`, or `Literouter`.** Test all partner integrations against local mock servers replaying the fixtures in `docs/ECOSYSTEM_CONTRACTS.md` §10 (copied into `test/fixtures/ecosystem/`).
2. **Separate host/port topology:** Shell runs at `http://localhost:8088` (dev) / `https://app.example.com` (prod). Never path-prefix proxy Terminal or StratLab-Pro. **Never** proxy Literouter Admin (`127.0.0.1:18430` — stays loopback/VPN-only).
3. **Fail soft:** If Terminal or StratLab-Pro `/api/eco/summary` is unreachable or returns an error, render an "Unavailable / Offline" card state and keep the portal usable.

---

## 1. Architecture & Core Components

- **Stack:** Node.js 22 + TypeScript + Express 4 + SQLite WAL (`better-sqlite3` or `node:sqlite`) for owner credentials/sessions + lightweight Vite/React (or SSR/SPA) frontend.
- **Ed25519 SSO Issuer (`docs/ECOSYSTEM_CONTRACTS.md` §2):**
  - `POST /auth/login`: Scrypt password verification, rate-limited, first-run bootstrap for `ECOSYSTEM_OWNER_SUB` (default `owner`). Issues `eco_session` cookie (`HttpOnly; Path=/; SameSite=Lax; Secure` except `localhost`, optional `Domain=` in prod).
  - Signs compact JWS (`alg: EdDSA`, `typ: JWT`, `kid`, `iss: ecosystem-shell`, `aud: ['terminal', 'stratlab']`, `sub`, `name`, `roles`, `sid`, `iat`, `exp` <= 30d) using `ECOSYSTEM_JWT_PRIVATE_KEY` via Node's built-in `crypto.sign(null, ...)`.
  - `POST /auth/logout`: Clears `eco_session`, validates `returnTo` against exact origin allowlist (`ECOSYSTEM_SHELL_URL`, `TERMINAL_PUBLIC_URL`, `STRATLAB_PUBLIC_URL`).
  - `GET /auth/me`: CORS with `Access-Control-Allow-Credentials: true` for `TERMINAL_PUBLIC_URL` and `STRATLAB_PUBLIC_URL`. Returns `{ sub, name, roles }` or `401`.
  - `GET /healthz`: Returns `{ "service": "shell", "contractVersion": "1.0.0" }`.
- **Zero-Dep App Switcher Web Component (`GET /eco/app-switcher.js`):**
  - `< 15 KB` ES module, zero external dependencies, Shadow DOM styled with `--eco-*` tokens (`ECOSYSTEM_CONTRACTS.md` §7A).
  - `<eco-app-switcher current="terminal|stratlab|shell">` renders a `44×44 px` grid button opening a menu: Home (Shell), Terminal, StratLab-Pro, signed-in user name (from `GET {SHELL}/auth/me`), and Log out.
- **Home Portal Dashboard (Web + Mobile PWA):**
  - Fetches `GET {TERMINAL_PUBLIC_URL}/api/eco/summary` and `GET {STRATLAB_PUBLIC_URL}/api/eco/summary` (E5) with `credentials: 'include'`.
  - Displays Watchlist / Active Alerts / Paper Day P&L card + Recent Backtests / Running Jobs / Drift Warnings card + quick launch cards.
  - Uses `--eco-*` design tokens, self-hosted `Inter` font, `manifest.webmanifest`, `>=44px` touch targets, and includes an iOS Add-to-Home-Screen note for Web Push.
- **Owner Ops & Integration Tooling (run by the owner once all 4 repos are ready):**
  - `docker-compose.ecosystem.yml`: Wires `ecosystem-shell` (`:8088`), `terminal` (`:5173`), `StratLab-Pro` (`:3000` + `worker`), and `Literouter` (`:18440` internal, `127.0.0.1:18430` loopback-only).
  - `scripts/smoke-ecosystem.mjs`: Verifies `/api/health` (`contractVersion: "1.0.0"`), `eco_session` SSO across apps, Literouter alias routing, Terminal `/api/export/bars` + `contentDigest`, StratLab `/api/signals/overlay`, Terminal→StratLab `/api/journal/fills` idempotency, and Smart Money snapshot export.
  - `scripts/backup-ecosystem.mjs`: Coordinated backup/restore manifest across Shell, Terminal, StratLab-Pro, and Literouter data directories.

---

## 2. Phased Roadmap & Acceptance Criteria

### Phase P0 — Scaffold & Ed25519 SSO Issuer
- **Deliverables:** Express + SQLite WAL auth store, `POST /auth/login`, `POST /auth/logout`, `GET /auth/me`, `GET /healthz`, `returnTo` origin allowlist, `test/fixtures/ecosystem/`.
- **Done When:**
  - `npm run lint` and `npm test` pass.
  - Signing the §2.4 `VALID` claims with the §2.4 test private key produces a token that verifies with the §2.4 test public key.
  - `EXPIRED`, `WRONGAUD`, and tampered-signature vectors are rejected; `returnTo` rejects unapproved origins.

### Phase P1 — `<eco-app-switcher>` & Home Portal UI (Web + Mobile PWA)
- **Deliverables:** `/eco/app-switcher.js` (`< 15 KB`), Home Portal dashboard consuming mocked E5 `/api/eco/summary` endpoints, `--eco-*` tokens, self-hosted Inter font, `manifest.webmanifest`, Playwright mobile tests (`375×812`) + CI workflow.
- **Done When:**
  - `/eco/app-switcher.js` is `< 15 KB`, renders `44×44 px` trigger, and fails soft when `/auth/me` is unreachable.
  - Portal renders gracefully when Terminal/StratLab mocks return `200`, `401`, or `503`/timeout.
  - Playwright `375×812`, `768×1024`, and `1280×800` checks pass with zero horizontal overflow and Lighthouse PWA/accessibility checks pass.

### Phase P2 — Owner Compose, Smoke Test & Backup Orchestration
- **Deliverables:** `docker-compose.ecosystem.yml`, `scripts/smoke-ecosystem.mjs`, `scripts/backup-ecosystem.mjs`, and `README.md` setup guide.
- **Done When:**
  - `docker compose -f docker-compose.ecosystem.yml config` validates cleanly.
  - `scripts/smoke-ecosystem.mjs` passes against local mock endpoints (and is ready for owner live run at Milestone M5).

---

## 3. Cross-Repo Milestone Schedule
| Milestone | Focus | Owner |
| :--- | :--- | :--- |
| **M0** | Contracts frozen (`ECOSYSTEM_CONTRACTS.md` v1.0.0) + pre-flight cleanups | All 4 |
| **M1** | Literouter P0 (6 aliases, `X-App-User-Id`, error codes) + Shell P0 (SSO issuer) | Literouter, Shell |
| **M2** | Terminal P0/P1 (SSO, `ECOSYSTEM_OWNER_SUB`, `/api/export/bars`, Smart Money) + StratLab P0/P1 | Terminal, StratLab |
| **M3** | Terminal P2c Paper OMS + `ClosedTradeFill` outbox ↔ StratLab `/api/journal/fills` | Terminal, StratLab |
| **M4** | Mobile/PWA polish, Playwright `375×812` + CI green across all 4 repos | All 4 |
| **M5** | Owner runs `docker-compose.ecosystem.yml` + `scripts/smoke-ecosystem.mjs` end-to-end | Owner |
