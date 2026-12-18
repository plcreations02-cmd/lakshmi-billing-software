# Lakshmi Billing Suite

Modular monolith billing, inventory, accounting, and GST business suite.

## Project Structure

```text
billing-software/
  frontend/          Next.js App Router UI (@pl/web)
  backend/           NestJS API & Prisma schema/migrations (@pl/api)
  packages/
    shared/          Shared Zod contracts & INR utilities (@pl/shared)
    ui/              Shared UI tokens & primitives (@pl/ui)
```

## Quick Start

Install dependencies from the project root:

```bash
pnpm install
```

Run both frontend and backend together with one command:

```bash
pnpm dev
```

### URLs
- **Frontend:** http://localhost:3000
- **Backend API:** http://localhost:3001
- **Swagger Docs:** http://localhost:3001/api/docs

### Useful Commands
- `pnpm dev` — Start frontend (`3000`) and backend (`3001`) together
- `pnpm dev:web` — Start frontend only
- `pnpm dev:api` — Start backend only
- `pnpm build` — Build all workspace packages, backend, and frontend
- `pnpm lint` — Type-check all workspace packages, backend, and frontend
- `pnpm test` — Run unit tests across workspace packages
- `pnpm db:validate` — Validate Prisma schema (`backend/prisma/schema.prisma`)
- `pnpm db:generate` — Generate Prisma Client
- `pnpm test:api:e2e` — Run backend PostgreSQL integration tests (`lakshmi_billing_dev`)
- `pnpm test:e2e` — Run Playwright browser E2E tests
