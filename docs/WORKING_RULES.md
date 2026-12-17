# Working Rules & Verification Gates

## 1. Architecture Rules
- Modular monolith in `apps/api` (NestJS) and `apps/web` (Next.js App Router). No microservices.
- Financial records (invoices, reversals/cancellations, stock ledger, party ledger) are append-only and immutable.
- Keep dependencies lean and avoid speculative abstractions (Ponytail principle).

## 2. Loop Library Cadence
Every prompt follows: **Spec -> Plan -> Build -> Test -> Review -> Commit**.

## 3. Gravitas Completion Gate
No prompt is complete without observed command output from:
```bash
pnpm lint && pnpm test && pnpm build
```
Plus:
- `pnpm db:validate` (`prisma validate`) when schema changes
- `pnpm test:e2e` (Playwright smoke) for web shell/UI changes
- Browser console & layout/a11y check with zero console errors
- Clean `git status` after committing
