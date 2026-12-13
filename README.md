# Wirtualna księga gości weselnych

Goście skanują kod QR, podają PIN i dodają zdjęcia oraz krótkie filmy bez zakładania konta. Wszyscy
oglądają wspólną galerię aktualizowaną na żywo. Para Młoda zarządza weselem w panelu: kod QR do
druku, moderacja, współadministratorzy, paczka ZIP. Po okresie przechowywania dane są automatycznie
usuwane.

## Struktura

| Katalog             | Zawartość                                                                  |
| ------------------- | -------------------------------------------------------------------------- |
| `apps/web`          | Next.js: strefa gościa `/w/[slug]`, panel `/dashboard`, API, SSE, webhooki |
| `apps/worker`       | pg-boss: miniatury (sharp, HEIC), ZIP, cykl życia wesel, twarde usuwanie   |
| `packages/core`     | Reguły domenowe: stany wesela, uprawnienia, limity planów, PIN, typy zadań |
| `packages/db`       | Schemat Drizzle, migracje, dostęp do danych ograniczony do jednego wesela  |
| `packages/services` | Konfiguracja (Zod), storage S3/R2, Cloudflare Stream, e-mail               |
| `docs/runbook.md`   | Wdrożenie, konfiguracja usług, postępowanie przy awariach                  |
| `PROJECT_MAP.md`    | Mapa architektury dla agentów AI: API, schemat, przepływy, konwencje       |
| `AGENTS.md`         | Polecenie: przeczytaj `PROJECT_MAP.md` przed zmianami w kodzie             |

## Uruchomienie lokalne

Wymagania: Node 22+, pnpm 12, Docker Desktop.

```sh
pnpm install
pnpm env:init               # .env z losowymi sekretami
pnpm local                  # Postgres, MinIO, Mailpit, migracje, dane startowe, web + worker
```

Aplikacja: http://localhost:3000, e-maile: http://localhost:8025. Konta testowe, polecenia i rozwiązywanie problemów: [`docs/local-dev.md`](docs/local-dev.md).

Konto superadmina na własny e-mail: `pnpm --filter @vgb/web create-superadmin <email> <hasło>`.

## Kontrola jakości

```sh
pnpm verify                 # format, lint, typecheck, testy, build
pnpm test:e2e:local         # Playwright na osobnej bazie vgb_test
pnpm verify:full            # przed wdrożeniem: verify + e2e + build obrazów Docker
```

Testy bazy działają na PGlite (Postgres w procesie), więc `pnpm test` nie potrzebuje Dockera.
