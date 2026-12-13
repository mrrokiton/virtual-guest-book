# Lokalne środowisko developerskie i testowe

Infrastruktura (Postgres, magazyn S3, Mailpit) działa w Docker Desktop, a aplikacje (`web`, `worker`) uruchamiają się natywnie z hot reloadem. Lokalne środowisko nie łączy się z produkcją. Każde polecenie z `scripts/local` sprawdza najpierw `.env` i przerywa pracę, gdy baza, S3, SMTP lub `APP_URL` nie wskazują na `localhost`, gdy `NODE_ENV=production` albo gdy ustawiony jest klucz usługi zewnętrznej (Resend, Cloudflare, Fly, Sentry).

## Pierwsze uruchomienie

Wymagania: Node 22+, pnpm 12, Docker Desktop z działającym WSL2.

```sh
pnpm install
pnpm env:init     # tworzy .env z .env.example i losuje sekrety; istniejącego .env nie nadpisuje
pnpm local        # infrastruktura, migracje, dane startowe, web + worker
```

`pnpm local` po kolei: uruchamia kontenery i czeka na ich gotowość, zakłada buckety `vgb-media` i `vgb-media-test`, wykonuje migracje, wgrywa dane startowe i startuje `pnpm dev`. Zatrzymanie: `Ctrl+C` (aplikacje) i `pnpm local:down` (kontenery).

| Usługa     | Adres                                   |
| ---------- | --------------------------------------- |
| Aplikacja  | http://localhost:3000                   |
| Mailpit    | http://localhost:8025                   |
| Konsola S3 | http://localhost:9001                   |
| Postgres   | `postgres://vgb:vgb@localhost:5432/vgb` |

## Dane startowe

Hasło wszystkich kont: `lokalne-haslo-123`.

| Konto                  | Rola                  |
| ---------------------- | --------------------- |
| `para@vgb.local`       | właściciel wesela     |
| `wspoladmin@vgb.local` | współadministrator    |
| `dj@vgb.local`         | DJ                    |
| `admin@vgb.local`      | superadmin (`/admin`) |

Wesele „Wesele lokalne” jest zatwierdzone i aktywne od dziś, PIN gości: `WESELE`. Ma włączone propozycje muzyki i bingo, kilka zadań bingo i dwie propozycje utworów. Adres strefy gości drukuje `pnpm db:seed`. Ponowne uruchomienie seeda niczego nie duplikuje, tylko wypisuje podsumowanie.

## Polecenia

| Polecenie             | Działanie                                                                                |
| --------------------- | ---------------------------------------------------------------------------------------- |
| `pnpm local`          | Pełny start (infrastruktura, migracje, seed, aplikacje)                                  |
| `pnpm local:infra`    | To samo bez aplikacji                                                                    |
| `pnpm dev`            | Same aplikacje (infrastruktura musi działać)                                             |
| `pnpm local:down`     | Zatrzymuje kontenery, dane zostają w wolumenach                                          |
| `pnpm local:logs`     | Logi kontenerów na żywo                                                                  |
| `pnpm db:migrate`     | Migracje                                                                                 |
| `pnpm db:generate`    | Nowa migracja po zmianie schematu                                                        |
| `pnpm db:seed`        | Dane startowe                                                                            |
| `pnpm db:reset`       | Kasuje lokalną bazę `vgb` i bucket `vgb-media`, potem migracje i seed                    |
| `pnpm verify`         | Format, lint, typecheck, testy jednostkowe, build                                        |
| `pnpm test:e2e:dev`   | Playwright na działającym `pnpm dev` (szybko, wspólna baza deweloperska)                 |
| `pnpm test:e2e:local` | Playwright na buildzie produkcyjnym, port 3100, baza `vgb_test`, bucket `vgb-media-test` |
| `pnpm verify:images`  | Próbny build obrazów Docker `web` i `worker`                                             |
| `pnpm verify:full`    | `verify` + `test:e2e:local` + `verify:images` (przed wdrożeniem)                         |

Pojedynczy plik e2e: `pnpm test:e2e:dev -- e2e/music.spec.ts`. Raport po błędzie: `pnpm --filter @vgb/web exec playwright show-report`.

Pełne wyczyszczenie, łącznie z bazą testową: `docker compose down -v`, potem `pnpm local`.

## Hot reload

`web` korzysta z `next dev`, a zmiany w `packages/*` są przeładowywane dzięki `transpilePackages`. `worker` działa przez `tsx watch` i restartuje się po zmianie swojego kodu lub pakietów. Zmiana `.env` wymaga ponownego uruchomienia `pnpm dev`.

## Sprawdzenie w przeglądarce

1. `http://localhost:3000/api/health` i `/api/health/db` zwracają `ok`.
2. Zaloguj się jako `para@vgb.local`, otwórz wesele w panelu.
3. Strefa gości: adres z podsumowania seeda, PIN `WESELE`. Wgraj zdjęcie i sprawdź, czy worker je przetworzył.
4. E-maile (rejestracja, zaproszenia, reset hasła) trafiają do Mailpit.

## Tryb uśpienia workera

Domyślnie worker działa stale. Aby sprawdzić tryb wybudzania, ustaw w `.env` `WORKER_EXIT_WHEN_IDLE=true`, `WORKER_WAKE_TOKEN=<dowolny ciąg>` i `WORKER_WAKE_URL=http://localhost:8081/wake`, a następnie uruchom ponownie `pnpm dev`. Bez `FLY_API_TOKEN` web nie uruchomi zatrzymanego procesu, więc `tsx watch` trzeba wtedy zrestartować ręcznie.

## Rozwiązywanie problemów

- **Docker Desktop nie startuje, błąd WSL lub „Virtual Machine Platform”.** W PowerShell jako administrator: `wsl.exe --install --no-distribution`, potem restart komputera. Jeśli nadal nie działa, włącz wirtualizację (Intel VT-x / AMD-V, SVM) w BIOS/UEFI.
- **„Docker nie odpowiada”.** Uruchom Docker Desktop i poczekaj, aż status zmieni się na „running”. Skrypty znajdują `docker.exe` także wtedy, gdy terminal otwarto przed instalacją Dockera i nie ma go w PATH.
- **Port 5432, 9000 lub 8025 zajęty.** Zatrzymaj lokalny Postgres lub inny kontener (`docker ps`) albo zmień mapowanie portu w `docker-compose.yml` i adresy w `.env`.
- **„Brak zmiennej …” albo „Brak bazy”.** Uruchom `pnpm env:init`, aby dopisać brakujące klucze, lub `pnpm local:infra`.
- **Dziwne błędy po zmianie gałęzi.** `pnpm db:migrate`; jeśli nie pomoże, `pnpm db:reset`.
- **Błędy `.next` po buildzie.** `pnpm build` i `next dev` używają tego samego katalogu `apps/web/.next`. Zatrzymaj `pnpm dev`, usuń `apps/web/.next` i uruchom ponownie.
- **`test:e2e:dev` nie widzi aplikacji.** Najpierw `pnpm local` lub `pnpm dev` w osobnym terminalu.
- **Obraz MinIO niedostępny (`pull access denied`).** Projekt nie używa już MinIO: usługa `minio` w `docker-compose.yml` uruchamia RustFS (zgodny z S3, te same porty i klucze), a buckety zakłada `aws-cli`. Nazwy usług zostały bez zmian. Wgrywanie zdjęć z przeglądarki wymaga CORS, który włącza `RUSTFS_CORS_ALLOWED_ORIGINS`.
- **Pliki `apps/web/AGENTS.md` i `CLAUDE.md` pojawiają się po `pnpm dev`.** Generuje je `next dev`; w `apps/web/next.config.ts` ustawiono `agentRules: false`, więc nie powinny wracać. `apps/web/next-env.d.ts` też jest generowany (jest w `.prettierignore`) i nie trzeba go commitować.
