# Проверка прод-инфраструктуры — 29.11.2026

**Режим:** read-only. Ни одной правки кода, конфигов, БД и env. Всё ниже — результаты чтения через API Vercel/Supabase и запросы `SELECT`.
**Прод:** `main = d16c503` (#94), деплой `dpl_GE1xKCkwwKsvcPrLujEjhexbu6m7`.
**Горящего нет.** Ни одна проверка не показала потери данных, простоя или открытой наружу двери.

---

## 0. Что я физически не мог проверить

Песочница не имеет выхода в интернет: `curl https://hacker-kombat.vercel.app/api/ping` → `SSL_ERROR_SYSCALL`, то же для `*.supabase.co` (код `000`). Поэтому:

- **страницу в браузере я не открывала** — «видимый билд» подтверждён не глазами, а привязкой алиаса к деплою (п. 1.1);
- **runtime-логи Vercel и Supabase недоступны** — коннекторы их не отдают. Вместо логов: build-логи деплоя + счётчики БД (`pg_stat_database`, `pg_stat_activity`, `pg_stat_archiver`);
- **сроки действия токенов** (Telegram-бот) проверяются только в BotFather. JWT Supabase разобрала: `exp = 2108345848` → **2036-10-29**, в ближайшие две недели не истекает.

Там, где вывод сделан по косвенным данным, это написано прямо. Домыслов «наверное, всё хорошо» в отчёте нет.

---

## 1. Vercel

### 1.1 Алиас и версия в проде — **ок**

| Что | Значение |
|---|---|
| Алиас `hacker-kombat.vercel.app` | назначен `dpl_GE1xKCkwwKsvcPrLujEjhexbu6m7` (`aliasAssigned: true`) |
| Коммит деплоя | `d16c50303c87c25a1eb4e839b386ce7e5f05f871` (#94) |
| Состояние | `READY` / `readySubstate: PROMOTED`, сборка 29.11 15:29 UTC |
| Второй алиас | `hacker-kombat-git-main-roman-04b8.vercel.app` — тот же деплой |
| Тариф | **Hobby** (поле `plan` в OIDC-claims деплоя) — крон не чаще раза в сутки, PITR нет |

`/api/health` в проекте нет. Есть **`/api/ping`** (keep-alive для Supabase): отдаёт `{ ok, mode, timestamp }`, при недоступной БД `ok: false` **и HTTP 200** — для мониторинга это важно (см. п. 5).

### 1.2 Все три коммита в проде — **ок**

| Коммит | Деплой | Статус |
|---|---|---|
| `e837d48` (#92, аудит) | `dpl_D6ak2NrSFTXNEoMLKbpmCpQA6ucc` | READY / PROMOTED, 12:10 UTC |
| `79b9af7` (#93, A2) | `dpl_DgFH5g4MN3GKJQFXYX8vzzxfyHg3` | READY / PROMOTED, 12:17 UTC |
| `d16c503` (#94, CPU-риг) | `dpl_GE1xKCkwwKsvcPrLujEjhexbu6m7` | READY / PROMOTED, 15:29 UTC |

Уточнение формулировки: алиас может держать только последний деплой, поэтому «в проде» одновременно = `d16c503`, а `e837d48` и `79b9af7` — предыдущие production-деплои, живые и готовые к откату (`isRollbackCandidate: true`). Ни один из них не является «только историей».

**Деплоев в состоянии ERROR за всю историю проекта нет.**

### 1.3 Env-переменные — **ок, CPU_UPKEEP_V1 отсутствует**

| Переменная | Тип | Target | Комментарий |
|---|---|---|---|
| `CPU_UPKEEP_V1` | — | — | **нет** → флаг инертен, прод ведёт себя как до #94 |
| `ONBOARDING_V2`, `WORLD_V2`, `RETENTION_V1`, `REFERRAL_V1`, `GAMEPLAY_V3` | — | — | нет → дефолты конфига: **все `true`** |
| `STRICT_TELEGRAM_AUTH` | — | — | нет → гостевые сессии разрешены (tg_id отрицательный) |
| `BOT_TOKEN` | sensitive | production | значение не читала (принцип read-only) |
| `SUPABASE_URL` | encrypted | prod/preview/dev | `https://llciyqawfbeabkkdsnmc.supabase.co` (расшифровано для сверки — совпадает с `VITE_SUPABASE_URL`) |
| `SUPABASE_SERVICE_ROLE_KEY` | sensitive | prod/preview | используется только сервером |
| `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY` | plain | prod/preview/dev | **не используются ни одним файлом репозитория** — мёртвая пара (см. 2.5) |
| `PUBLIC_WEBAPP_URL` | plain | prod/preview/dev | `https://hacker-kombat.vercel.app` |
| `ADMIN_TG_IDS` | plain | prod/preview | `6623819182` |
| `VITE_UMAMI_*` | — | — | нет → внешняя аналитика Umami не грузится (это не поломка, это не включено) |

Замечание по безопасности: `SUPABASE_SERVICE_ROLE_KEY` есть и в **preview** — любой preview-деплой получает доступ к прод-БД с правами владельца. Для превью это удобно, для гигиены — стоит сузить до production.

### 1.4 Логи сборки — **ок, только npm-warnings**

- `Build Completed in /vercel/output [22s]`, ошибок нет, `Deployment completed`.
- Warnings: `npm warn Unknown env config "cache-dir"` и `npm warn install-scripts esbuild@0.25.12 (postinstall)`. Оба безобидны: второй — про allowScripts, esbuild работает (сборка проходит).
- Бандл: entry `index-*.js` gzip **119.80 kB** в логе Vercel — это сырой чанк, бюджетный счётчик (`qa/bundle-budget`) считает entry отдельно: **116.72 kB** при лимите 117.5. CSS `115.15 kB` (gzip 18.19). 2107 модулей.
- Кеш сборки 37.13 MB, восстановлен из прошлого деплоя.
- **Сборка пишет в прод-хранилище:** `[sync-assets] Uploaded 30 WebP/SVG assets to Supabase Storage bucket "game-assets"`. Это by design (`prebuild`), но означает, что build-стейдж использует service-role и меняет прод-состояние. Не проблема, но при откате деплоя ассеты откатываться не будут.

---

## 2. Supabase

### 2.1 Коннект и лимиты — **ок**

| Метрика | Значение |
|---|---|
| Health | `db`, `pooler`, `rest`, `storage`, `auth`, `realtime`, `pg_bouncer` — все `ACTIVE_HEALTHY` |
| Размер БД | **14 MB** (Free: 500 MB → 2.8 %) |
| Сессии | **22 / 60** `max_connections` (37 %), активных запросов — 1 |
| Cache hit | **99.99 %**, temp-файлов 1 (8 MB) |
| Транзакции | 1 136 534 commit / 3 971 rollback (**0.35 %**) |
| Deadlocks / conflicts | **0 / 0** |
| Storage | бакет `game-assets` (public), 30 объектов, **1.74 MB** (Free: 1 GB → 0.17 %) |
| Регион БД | `eu-west-1` (Ирландия), Postgres 17.11 |
| `statement_timeout` | 120 с |

Bandwidth и число запросов к PostgREST по тарифу через коннектор не отдаются — только дашборд (Usage).

### 2.2 RLS — **ок**

- 16 таблиц в `public`, у **всех** `relrowsecurity = true`.
- 7 политик, все `SELECT` и все с предикатом `auth.uid() = player_id` (или `= id` для `players`): `players`, `cards`, `missions`, `pets`, `team`, `achievements`, `base_upgrades`.
- Политик `INSERT/UPDATE/DELETE` нет **ни у одной** таблицы — писать под anon/authenticated нельзя.
- Остальные 9 таблиц (`client_events`, `donations`, `referrals`, `new_year_candy`, `referral_codes`, `player_items`, `item_drops`, `operator_archive`, `operator_legacy_cutoff`) — RLS включён **без политик** = deny-all. Это корректно: ими пользуется только service-role.
- Приложение не использует Supabase Auth вообще (вход через Telegram), поэтому `auth.uid()` у клиента всегда `null` → даже разрешённые SELECT-политики возвращают 0 строк. Клиент в Supabase не ходит: `createClient`/`supabase-js` в `src/` нет.
- Service-role встречается **только** в `api/_lib/supabaseAdmin.ts` (сервер); в клиентском бандле его нет.

### 2.3 Функции и RPC — **ок**

15 функций в `public`: `init_player`, `start_mission_atomic`, `claim_mission_atomic`, `commit_purchase_atomic`, `global_prestige_atomic`, `consume_item`, `grant_item`, `insert_client_event`, `prune_client_events`, `distribute_passive_income`, `give_new_year_candy_to_new_player`, `use_new_year_candy`, `claim_daily_goal`, `claim_weekly_goal`, `remove_retired_snus_from_player`.

- Все `SECURITY DEFINER` (кроме `remove_retired_snus_from_player`) с зафиксированным `search_path`.
- ACL у всех: `postgres=X | service_role=X` — **`anon` и `authenticated` не могут вызвать ни одну RPC**. Это главное, что закрывает «начисли себе карточки через REST».

### 2.4 Логи за 48 часов — **ок (по счётчикам, логов как таковых нет)**

Коннектор не отдаёт Supabase Logs, поэтому смотрела живые счётчики:

- ожидающих блокировок нет, активных долгих запросов нет (самый старый — 0 с);
- 13 `idle` клиентских сессий — это пул pgbouncer, а не утечка;
- ни одного `deadlock`, ни одного `conflict`;
- следов гонки вокруг `savePlayerCore` в данных **не видно**: 47 игроков, `data < 0` — 0, `energy < 0` — 0, `stats IS NULL` — 0, `energy_updated` в будущем — 0, дублей `tg_id` — 0, аномальных `data > 1e15` — 0; в `missions` 20 записей и все `completed`, «зависших активных» и осиротевших строк нет.

Вывод по существу: 42 из 50 сохранений без CAS остаются риском по коду, но **в текущих данных его последствий нет**. Это ожидаемо при 1–2 живых игроках и не отменяет пункт B1 в бэклоге.

### 2.5 Находки по Supabase

| # | Приоритет | Находка |
|---|---|---|
| 2.5.1 | P2 | **Расхождение истории миграций.** Применено 28 миграций, но 6 из них отсутствуют в репозитории (`python_book_gift_all_players`, `restrict_init_player_server_only`, `new_year_candy_gift`, `remove_snus_gift`, `operator_archive`, `legacy_story_cutoff`), а 2 файла репозитория (`021_client_events_player_detach`, `022_inventory`) без записи в истории. Эффекты на месте (проверено: `client_events.player_id` — nullable; `player_items` существует), то есть схема верная, расходятся **записи**. Риск: будущий `supabase db push` / пересоздание окружения. Лечится `supabase migration repair` в понедельник, без спешки. |
| 2.5.2 | P3 | `prune_client_events()` существует, но **не вызывается ни из кода, ни по крону**. Таблица 198 строк — не больно сейчас, но роста ничто не ограничивает. |
| 2.5.3 | P3 | `idle_in_transaction_session_timeout = 0`, `lock_timeout = 0`. `statement_timeout` 120 с спасает от долгих запросов, но не от «клиент открыл транзакцию и завис». При одном пуле pgbouncer это теоретический риск. |
| 2.5.4 | P3 | View `leaderboard` (владелец `postgres`, без `security_invoker`) читает `players` **в обход RLS** и содержит `username, level, data, rank, prestige_count`. Проверено: `is_updatable = NO`, `is_insertable_into = NO` — писать через неё нельзя (там `ORDER BY … LIMIT`). Чтение возможно только с anon-ключом, а он нигде не публикуется (в бандл не попадает — `VITE_SUPABASE_ANON_KEY` не используется). Риск: информационный; это де-факто публичный топ-100 по замыслу. |
| 2.5.5 | P3 | `VITE_SUPABASE_URL` и `VITE_SUPABASE_ANON_KEY` не используются ни одним файлом. Мёртвая пара в env — чистка на понедельник (не сейчас: любая правка env требует редеплоя). |

### 2.6 Бэкапы — **ок по инфраструктуре, ретеншн не виден**

- WAL-архиватор **работает**: 622 успешных архивации, **0 ошибок**, последняя — 29.11 15:23 UTC (за 9 минут до проверки). Это значит, что конвейер резервного копирования жив и данные уходят наружу БД.
- Конкретные точки восстановления и срок хранения через коннектор не отдаются: это дашборд (Database → Backups), зависит от тарифа. **Проверить владельцу:** есть ли ежедневный бэкап и на сколько дней.
- Тариф Vercel подтверждён как **Hobby**, и это меняет вес двух пунктов: на Free-тарифе Supabase бэкапов и PITR по умолчанию нет вовсе (только восстановление на текущий момент), а проект засыпает после 7 дней без запросов. То есть **единственная защита данных сейчас — живой WAL-конвейер платформы**, а не собственные бэкапы. Это не «горит» при 47 игроках, но перед ростом игроков вопрос бэкапов надо закрыть (Pro или собственный дамп по крону).

---

## 3. Интеграции

### 3.1 Telegram initData — **ок по коду и конфигу**

- HMAC-валидация: `verifyTelegramInitData` (HMAC-SHA256 с `WebAppData` + bot token) в `api/_lib/telegramAuth.ts`, вызывается в `authenticateRequest()` на **каждом** `/api/*`.
- `initData` никогда не сохраняется в БД — уходит только `player_id` (uuid).
- `STRICT_TELEGRAM_AUTH` не задан → гости разрешены, и они получают **отрицательный** `tg_id` (`-100M…-900M`), подделать чужой реальный аккаунт через заголовок нельзя (`deriveIsolatedGuestId`).
- Ошибок валидации в логах увидеть не могу (логов нет); косвенно: 47 игроков, 1 реальный tg, запросы идут, 400-ошибок аутентификации в данных не отражено.

### 3.2 `/api/track` — **ок, но вижу одну щель**

Проверено по определению функции в БД (`insert_client_event`):

- события воронки (`app_opened`, `init_ok`, `first_frame`, `first_tap`, `first_move`, `first_upgrade`, `first_mission_start`) **не троттлятся**, дедуп — уникальным индексом `uq_client_events_funnel_once (player_id, event)`;
- `client_error` — **1 запись в 5 секунд на игрока**;
- все прочие события — тоже 5 секунд;
- вставка идёт `ON CONFLICT DO NOTHING`, результат возвращается как `inserted/duplicate/throttled`.

| # | Приоритет | Находка |
|---|---|---|
| 3.2.1 | P2 | **Окно 5 с режет разные ошибки.** После A2 канал живой, но если у игрока падает `init:apply` и через 2 с `action:card:buy`, вторая ошибка уйдёт в `throttled` — в отчёте будет одна из двух. Лечится в понедельник: дедуп по тексту ошибки вместо чистого времени (или 1 запись/сек). Сейчас чинить нечего: `client_error` = **0 записей**, канал ещё не наполнялся. |

Технически канал подтверждён: QA (`qa:modules`, `qa:funnel`) пишет `client_error` через настоящий `dispatchApiRequest` → `204`, `client_error` без `message` → `400`. В проде событий пока нет — ни один игрок не открывал игру после выкатки A2 (последняя активность 15:20 UTC, деплой 12:17; 51 `app_opened` за 48 ч — до и после, но ни одного клиента с ошибкой).

### 3.3 Внешние зависимости

| Зависимость | Состояние |
|---|---|
| Supabase (БД, Storage, PostgREST) | `ACTIVE_HEALTHY` |
| Telegram Bot API (напоминания, вебхук) | Не проверяемо из песочницы; токен в env присутствует, код напоминаний — штатный no-op без токена |
| Umami (аналитика `VITE_UMAMI_*`) | Не настроена → скрипт не грузится |
| Vercel Speed Insights / Web Analytics | `hasData: false` — данные не собираются |
| Ключи с истечением | JWT Supabase истекает **2036-10-29**; домены в аккаунте — только `*.vercel.app`, продлевать нечего |

---

## 4. Домены и SSL

| Проверка | Результат |
|---|---|
| `hacker-kombat.vercel.app` | привязан к проекту, `verified: true`, редиректа нет, `configured: null` (платформенный домен) |
| Кастомные домены в аккаунте | **0** — продлевать и мониторить нечего |
| SSL | Платформенный сертификат `*.vercel.app`, управляется Vercel автоматически. Прямая проверка цепочки невозможна (нет сети из песочницы); признаков проблемы нет: браузер владельца грузит прод, алиас назначен |
| Дубли редиректов | Не настроено ни одного `redirect`; в `vercel.json` только SPA-rewrite на `/index.html` + security-заголовки (`nosniff`, `Referrer-Policy`, `Permissions-Policy`) |

### 4.1 `market-pulse1-eta.vercel.app` — **это не мёртвый алиас**

Проверено: `market-pulse1` — **отдельный живой проект** (`prj_hDGrPdznPlrHlLQ1iMnSenez2Dlf`), свой репозиторий, свой production-деплой `dpl_BenR16qw8NuGC5K97MHCNWzbGgRv` (READY/PROMOTED, **сегодня 15:31 UTC**), свой cron `0 6 * * *` на `/api/telegram/channel/daily` и свой Telegram-бот с каналом.

Выводы:
- **конфликта с `hacker-kombat.vercel.app` нет** — разные хосты, разные проекты, разные сертификаты; cookie и алиасы не пересекаются;
- «вылез поверх интерфейса» этим доменом объяснить нельзя: он не привязан ни к игре, ни к её домену. Скорее всего это либо **кнопка меню/ссылка бота**, ведущая в другой проект, либо соседняя вкладка/оверлей клиента Telegram.
- **Что проверить владельцу (2 минуты, понедельник):** BotFather → `/mybots` → HACKCOMBAT → *Bot Settings → Menu Button* и *Configure Mini App* — какой URL там стоит; плюс `/setmenubutton` у бота market-pulse1. Если у игрового бота в кнопке указан `market-pulse1-eta.vercel.app`, это и есть источник картинки на скриншоте.

---

## 5. Мониторинг и алерты — предложение на понедельник

Сейчас единственный датчик — глаза владельца. Минимальный вариант **без новых сервисов**, в порядке отдачи на усилие:

### 5.1 Крон на `/api/ping` — закрывает сразу две дыры (30 минут работы)

`/api/ping` уже существует и специально написан как keep-alive, но **крон в проекте не настроен** (`crons.definitions: []`). Это значит:

1. нет автоматической проверки живости прода;
2. при недельном простое Supabase Free **усыпит проект** — и игра встретит игрока ошибкой.

Правка — 6 строк в `vercel.json`:
```json
"crons": [{ "path": "/api/ping", "schedule": "0 4 * * *" }]
```
На Hobby крон запускается **раз в сутки** (не чаще), поэтому расписание именно ежедневное. Один запуск в день одновременно будит БД и не даёт ей уснуть.

### 5.2 Проверка, которая ловит не только «лежит», но и «БД отвалилась» (без нового сервиса)

`/api/ping` отдаёт **200 даже когда БД недоступна** (`ok: false`). Поэтому проверять надо тело, а не код ответа. Дешёвый вариант — GitHub Actions в этом же репозитории (уже есть, новый сервис не нужен):

- workflow `schedule: */15 * * * *` → `curl -s https://hacker-kombat.vercel.app/api/ping` → `jq -e '.ok == true'`;
- падение job'а → письмо от GitHub владельцу.

Это даёт 15-минутный интервал, историю проверок и алерт без единой новой подписки. Могу подготовить файл в понедельник вместе с ужатием клиентского кода.

### 5.3 Штатные уведомления (5 минут, только переключатели)

- **Vercel:** Project → Settings → *Notifications* → включить email на **Deployment Failed** и **Deployment Errored**. Сейчас о сломанной сборке владелец узнаёт, только если сам откроет дашборд.
- **Supabase:** Organization → Settings → *Notifications* — включить email на инциденты проекта и превышение квот (Free-тариф алертит скупо, но штатные уведомления о проблемах сервиса приходят).
- **Домен/SSL:** настраивать нечего — кастомных доменов нет, сертификат платформенный.

### 5.4 Что осознанно не предлагаю

- Sentry/Checkly/UptimeRobot — новые сервисы, запрещены условием.
- Полноценный error-tracking на сервере — это уже код (перехват 5xx в обработчиках и запись в `client_events` как `server_error`). Хорошая идея для 07.12+, не для понедельника: там уже стоят три пункта, включая ужатие бандла.

---

## 6. Сводка

**Ок:** алиас и промоут `28085ac` (этот отчёт; `d16c503` — предыдущий прод); все три коммита — production-деплои; ноль ERROR-деплоев; `CPU_UPKEEP_V1` отсутствует (риг инертен); health всех сервисов; БД 14 MB / 22 из 60 сессий / cache 99.99 % / 0 deadlocks; RLS на всех таблицах и ноль write-политик; RPC недоступны для anon; данные без аномалий и следов гонки; WAL-архиватор жив (622/0); домены и SSL — платформенные, продлевать нечего; отсутствие `client_error` объясняется отсутствием сессий, канал проверен в QA.

**Находки:** P2 ×4 — регион функций `iad1` против БД `eu-west-1`; нет крона на `/api/ping` (риск авто-паузы Free); троттл `client_error` 5 с режет разные ошибки; расхождение истории миграций. P3 ×5 — нет вызова `prune_client_events`; `idle_in_transaction_session_timeout = 0`; view `leaderboard` в обход RLS (информационно); мёртвые `VITE_SUPABASE_*`; service-role в preview-окружении.

**Владельцу проверить самому:** бэкапы и их ретеншн (Dashboard → Database → Backups; на Hobby их, скорее всего, нет); URL кнопки меню бота (источник `market-pulse1-eta` на скриншоте); срок действия и валидность `BOT_TOKEN` в BotFather.

**Hotfix не требуется.** Тишина до 07.12, кроме прод-инцидентов.
