# Agent instructions

Read `PROJECT_MAP.md` before starting any task. It is the primary reference for architecture, directory layout, dependencies, API, database schema, and conventions.

If `PROJECT_MAP.md` disagrees with the code, update the map before changing behavior. After a change that affects architecture, directories, the API, the database schema, or a major flow, update only the sections that changed.

Do not invent files, endpoints, or schema. Distinguish implemented behavior from items marked planned in the map.

Product context and the local runbook live in `README.md`, `docs/runbook.md`, and `tasks/todo.md`. Those files do not replace `PROJECT_MAP.md`.

App queries go through `@vgb/db` (`weddingScope` for one wedding). Do not import `drizzle-orm` from `apps/`. Domain rules belong in `@vgb/core`. Shared storage, video, email, and env parsing belong in `@vgb/services`.

User-facing copy is Polish. Do not commit `.env` or live secrets.

## Weryfikacja lokalna

Full guide: `docs/local-dev.md`. Never run commands against a non-local `.env`; `scripts/local` refuses to, and so should you. Do not use production data.

- Start: `pnpm local` (or `pnpm local:infra` + `pnpm dev`). Health: `http://localhost:3000/api/health` and `/api/health/db`.
- Seeded accounts (password `lokalne-haslo-123`): `para@vgb.local`, `wspoladmin@vgb.local`, `dj@vgb.local`, `admin@vgb.local`. Guest PIN `WESELE`; `pnpm db:seed` prints the guest URL. Emails land in Mailpit at `http://localhost:8025`.
- After every code change: `pnpm lint`, `pnpm typecheck`, `pnpm test`.
- After a UI or flow change: check it in the browser at `http://localhost:3000`, then run the affected spec with `pnpm test:e2e:dev -- e2e/<file>.spec.ts`.
- Before a deploy: `pnpm verify:full`.
- If Docker is unavailable, say so and list which checks did not run.
