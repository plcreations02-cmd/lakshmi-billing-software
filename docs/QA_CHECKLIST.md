# QA Checklist (AAS QA)

## Prompt 1 Baseline
- [ ] `pnpm lint` passes across all workspaces
- [ ] `pnpm test` passes (API Jest unit + Supertest e2e `/health`)
- [ ] `pnpm build` succeeds for `packages/shared`, `packages/ui`, `apps/api`, `apps/web`
- [ ] `pnpm db:validate` passes for `apps/api/prisma/schema.prisma`
- [ ] `pnpm test:e2e` Playwright smoke passes against `apps/web`
- [ ] Browser DevTools check confirms 0 console errors and baseline layout/a11y
- [ ] `scripts/k6/smoke.js` placeholder present for load testing in later prompts
