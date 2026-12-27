# Meridian Care — AI-Powered Smart Hospital Management System

Full-stack hospital resource optimization and intelligent decision-making platform built with **React**, **TypeScript**, **Tailwind CSS**, **Recharts**, **Express.js**, **PostgreSQL**, **Drizzle ORM**, and **Firebase Authentication**.

> **Note on Database & ORM**: In this environment, PostgreSQL is provisioned via Cloud SQL and accessed through **Drizzle ORM** (`src/db/schema.ts`) rather than Prisma.

## Key Modules

1. **Admin Dashboard** — Real-time KPIs, 30-day occupancy trend, department resource distribution, daily/monthly admission trends, utilization indices, recent activity log, and critical alerts computed directly from PostgreSQL.
2. **Patient Management** — Full CRUD, profile view, search, department/status filters, bed assignment, and atomic discharge workflow that automatically releases assigned beds and updates historical metrics.
3. **Bed Management** — Interactive grid across General Ward, ICU, Emergency, and Private Ward with conflict-safe allocation, release, status indicators, and occupancy percentages.
4. **Staff Management** — Roster for Doctors, Nurses, Technicians, and Administrative staff with shift assignments, workload tracking, threshold charts, and shortage alerts.
5. **Equipment Management** — Asset fleet tracking, utilization metrics, inline status controls (Available / In Use / Maintenance), and automated maintenance notifications.
6. **Inventory Management** — Medical supplies, PPE, surgical supplies, and consumables with atomic Stock In / Out transactions, transaction history log, and automatic low-stock threshold alerts.
7. **AI Predictions** — Real statistical time-series forecasting engine (`src/lib/forecasting.ts`) using **Holt's Double Exponential Smoothing blended with OLS Linear Regression** over 90 days of historical hospital data, 95% confidence bounds, 7/14/30-day horizons, burn-rate inventory depletion projections, and optional Gemini executive summaries when `GEMINI_API_KEY` is configured.
8. **Resource Allocation** — Automated optimization engine (`src/lib/optimizer.ts`) generating bed, staffing, inventory, and equipment recommendations requiring explicit administrator approval (Accept / Reject / Complete).
9. **Reports & Analytics** — Six database-backed reports with department/date filters, Recharts distribution charts, downloadable CSV export, and printable layouts.
10. **Settings & Governance** — Password management, department occupancy/staffing thresholds, user role-based access management (Administrator / Department Manager / Hospital Staff), and demo dataset reset.

## Architecture

- **Frontend**: `src/pages/*`, `src/components/*`, `src/context/AuthContext.tsx`
- **Backend API**: `server.ts` (Express REST API + Vite middleware on port 3000)
- **Database**: `src/db/schema.ts` (14 normalized PostgreSQL tables), `src/db/index.ts`, `src/db/seed.ts`
- **Analytics & Optimization**: `src/lib/forecasting.ts`, `src/lib/optimizer.ts`
- **Authentication & RBAC**: `src/middleware/auth.ts`, `src/lib/auth-crypto.ts`, `src/lib/firebase.ts`, `src/lib/firebase-admin.ts`

## Authentication & Demo Administrator Access

Two secure sign-in methods are supported:

1. **Google Sign-In (Firebase Auth)**: Click **Continue with Google** on the login screen. The first account to sign in automatically receives the **Administrator** role.
2. **Email & Password Sign-In / First-Run Setup**:
   - Use the **Create Account** tab on the login screen if no users exist yet — the first registered account becomes **Administrator** (passwords are hashed with Node `crypto.scrypt` and per-user random salts).
   - For scripted local seeding of a demo administrator without hardcoding passwords, set `DEMO_ADMIN_EMAIL` and `DEMO_ADMIN_PASSWORD` in your environment before booting the server (see `.env.example`).

Session tokens issued for email/password logins are signed with HMAC-SHA256 and held strictly in memory (never saved to `localStorage`).

## Environment Variables

Configure these variables in `.env` (or AI Studio Secrets):

- `SQL_HOST`, `SQL_USER`, `SQL_PASSWORD`, `SQL_DB_NAME` — PostgreSQL connection credentials
- `SQL_ADMIN_USER`, `SQL_ADMIN_PASSWORD` — Migration / schema push credentials
- `GEMINI_API_KEY` — Optional; enables narrative executive summaries on the AI Predictions page (local statistical summaries run automatically without it)
- `DEMO_ADMIN_EMAIL`, `DEMO_ADMIN_PASSWORD` — Optional; seeds a demo administrator account without committing credentials

## Running Locally

### Prerequisites
- **Node.js** and **npm**
- **PostgreSQL** running locally with a database created (e.g. `meridian_care`)
- A `.env` file copied from `.env.example` with your PostgreSQL credentials (`SQL_HOST`, `SQL_DB_NAME`, `SQL_USER`, `SQL_PASSWORD`, `SQL_ADMIN_USER`, `SQL_ADMIN_PASSWORD` — locally, `SQL_ADMIN_USER`/`SQL_ADMIN_PASSWORD` are the same as `SQL_USER`/`SQL_PASSWORD`).

### First-Time Setup

```bash
# 1. Install dependencies (--legacy-peer-deps avoids the vite@8 vs esbuild@0.25 peer conflict)
npm install --legacy-peer-deps

# 2. Push the database schema to PostgreSQL
npx drizzle-kit push --config=src/db/drizzle.config.ts --force

# 3. Start the app (frontend + backend on http://localhost:3000)
npm run dev
```

> **Note:** `react-is@^19` (peer dependency of `recharts`) is already included in `package.json`. If you ever see `Failed to resolve import "react-is"`, run `npm install react-is@^19 --legacy-peer-deps`.
>
> **Auth note:** On `localhost`, use the **Create Account** or **Sign In** (Email/Password) tab unless `localhost` is added as an Authorized Domain in the Firebase project console.

### Subsequent Runs

```bash
npm run dev
```

For a production build:

```bash
npm run build
npm start
```

The synthetic demonstration hospital dataset (6 departments, 44 beds, 29 patients, 29 staff, 16 equipment groups, 16 inventory items, and 90 days of daily historical metrics) initializes automatically on the first authenticated request.

## Forecasting Methodology & Limitations

- **Bed & Equipment Demand**: Hybrid Holt Double Exponential Smoothing (α = 0.35, β = 0.15 with horizon damping) blended with Ordinary Least Squares regression.
- **Staffing Requirements**: Projected occupied bed count scaled by department acuity ratios (`1:1.5` for ICU/Emergency, `1:2.2` for other wards).
- **Inventory Depletion**: Current stock minus configured daily burn rate over the selected horizon.
- **Limitations**: This transparent baseline model does not capture unscheduled mass-casualty surges, seasonal epidemics, or external supply-chain disruptions. All critical resource decisions require human administrator confirmation.
