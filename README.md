# Менеджер ВБ — базовая платформа

Самостоятельный монорепозиторий: NestJS 11, Next.js 16, TypeScript, PostgreSQL 17, TypeORM, npm workspaces. WB-интеграции и бизнес-логика модулей пока не реализованы.

## Запуск с нуля

Нужен Docker с Compose. Локальная установка Node.js не требуется.

```sh
cp .env.example .env
docker compose up --build -d
docker compose ps
```

Откройте http://localhost:3000. Если порты заняты, добавьте в `.env` `WEB_HOST_PORT=3100`, `API_HOST_PORT=3101`, `NEXT_PUBLIC_API_URL=http://localhost:3101/api` и измените `CORS_ORIGIN=http://localhost:3100`; пересоберите web. API: http://localhost:3001/api, health: http://localhost:3001/api/health. Миграции и сид запускаются автоматически перед API; `synchronize=false`. Файл `.env` исключён из Git и Docker build context.

Демонстрационные учётные записи (локальная разработка):

| Email                | Пароль                 | Доступ                              |
| -------------------- | ---------------------- | ----------------------------------- |
| admin@example.test   | Admin-Dev-Only-2026!   | Администратор, все модули           |
| manager@example.test | Manager-Dev-Only-2026! | A/B и сравнение: edit; товары: view |

Администратор задаётся через `ADMIN_EMAIL` / `ADMIN_PASSWORD`. Сид создаёт отсутствующие записи, не сбрасывает пароли, роли или изменённые права существующих пользователей. Повторный запуск:

```sh
docker compose exec api npm run seed -w @wb/api
```

Параметры `.env.example` предназначены для локального запуска. Перед размещением сервиса замените JWT_SECRET, пароль администратора и пароль PostgreSQL (согласованно в Compose и DATABASE_URL). Демонстрационный менеджер создаётся сидом; отключите его через интерфейс при использовании реальных данных. Порты опубликованы только на 127.0.0.1.

## Разработка

Для запуска без контейнера приложения нужен Node.js 22 и npm. Установите зависимости `npm ci`; укажите доступный адрес PostgreSQL в DATABASE_URL и экспортируйте переменные из `.env` в окружение процессов. При запуске из workspace dotenv также читает `.env` рабочего каталога. По умолчанию PostgreSQL наружу не опубликован.

```sh
npm run build -w @wb/api
npm run migration:run -w @wb/api
npm run seed -w @wb/api
npm run dev:api
npm run dev:web
```

Миграции TypeScript в dev: `npm run migration:dev -w @wb/api`. В production используются те же классы миграций, скомпилированные в `dist`. Общий DataSource: `apps/api/src/data-source.ts`. Доступ к данным через параметризованные SQL-запросы TypeORM EntityManager; мутации пользователя и аудит выполняются в одной транзакции. Новые миграции следует явно подключать в DataSource.

## Авторизация и права

Пароли хешируются Argon2id (нативная сборка проверяется в Debian Node Docker image). JWT содержит `sub`, версию сессий и стандартные `iat`/`exp`; срок задаёт JWT_TTL_SECONDS. Пароль и хеш не входят в ответы или аудит. При каждом запросе guard читает актуальную роль и is_active из БД. Выход отзывает все токены пользователя; смена пароля также отзывает все сессии. Публичны только login и health. Login ограничен 10 попытками за минуту на IP; счётчики in-memory предназначены для одного экземпляра API. Браузер обращается к API напрямую (NEXT_PUBLIC_API_URL, по умолчанию http://localhost:3001/api), поэтому лимит применяется к IP клиента. Для внешнего размещения задайте этот URL перед сборкой web и согласуйте CORS_ORIGIN. Если добавляете reverse proxy, настройте доверие только к известным proxy и передачу реального IP.

- admin имеет полный доступ; управление пользователями дополнительно защищено RolesGuard.
- user видит только назначенные модули. view разрешает чтение, edit — чтение и изменение.
- users — только администратору, назначать этот модуль пользователю нельзя.
- При смене роли индивидуальные права очищаются, чтобы после понижения не восстановились устаревшие назначения.
- `/settings/profile` доступен любому авторизованному пользователю через имя в шапке; `/settings` требует право settings.
- 401 очищает sessionStorage и открывает login. 403 показывает «Недостаточно прав», сохраняя сессию. Права меню обновляются при навигации и возвращении фокуса окна.

Добавить модуль: вставить запись в `modules` новой миграцией или дополнить сид для новых установок, добавить человекочитаемый URL в `paths` (`apps/web/src/components/auth.tsx`) и защищённую страницу с `<Shell module="code">`. Без собственного URL меню автоматически ведёт на `/modules/code` с защищённой заглушкой. Backend-методы защищать `@RequirePermission('code','view'|'edit')`. Матрица и меню читают modules из API автоматически.

Основные маршруты:

- `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/me`.
- `PATCH /api/auth/profile` — `{name,position}`; `PUT /api/auth/password` — `{currentPassword,newPassword}` (от 12 символов).
- `GET /api/modules` — доступные модули и уровни.
- `GET/POST /api/users`, `PATCH /api/users/:id`, `GET/PUT /api/users/:id/access`.
- `GET /api/ab-tests`, `POST /api/ab-tests` — безопасные заглушки для проверки view/edit, без изменения бизнес-данных; `GET /api/card-compare`, `GET /api/products` — заглушки.

## Проверки

```sh
# Пересобрать image после изменения исходников
docker compose build
# Изолированная БД manager_wb_test пересоздаётся; рабочая БД не затрагивается
./scripts/test.sh
docker compose exec api npm run lint
docker compose exec api npm run format:check
```

`npm test` запускает интеграционные тесты на DATABASE_URL; используйте только отдельную тестовую БД. Тесты поднимают реальный Nest HTTP server и PostgreSQL, проверяют health 200/503 (503 через симуляцию отказа запроса), login, guards, смену роли/активности, уровни view/edit, аудит, идемпотентность сида, отзыв токенов, профиль, смену пароля и rate limit.

Проверка полностью чистого старта (удаляет локальные данные **только этого Compose-проекта**):

```sh
docker compose down -v
docker compose up --build -d
docker compose ps
```

Форматирование: `npm run format`; проверка: `npm run format:check`; lint: `npm run lint`; сборка: `npm run build`. Версии зависимостей зафиксированы package-lock.json. Vitest актуальной версии; override glob для TypeORM устраняет известные проблемы его устаревшей транзитивной зависимости.

## Шаг 2: WB и товары

Адреса: web http://localhost:3101, API http://localhost:3100/api. HR-портал не используется.

В `.env.example` включён `MOCK_WB=true`. При пустом токене соответствующий адаптер также работает с JSON-фикстурами, без сети. Сид добавляет 100000001 и 100000002; для добавления через интерфейс используйте 100000003. Изображения демонстрационные. Неизвестный nm_id возвращает 404; повторное добавление — 409 с предложением обновить существующий товар.

Для реального режима установите `MOCK_WB=false`, `WB_CONTENT_TOKEN` (категория Контент, чтение/запись), `WB_PROMOTION_TOKEN` (Продвижение, только чтение), перезапустите API. Токены создаются в настройках кабинета продавца: [инструкция WB](https://dev.wildberries.ru/docs/openapi/api-information). Токены никогда не передаются браузеру. Content возвращает карточки собственного кабинета, а не произвольные товары маркетплейса. Реальную загрузку можно проверить вводом собственного nm_id в форме «Добавить товар».

`WB_RATE_LIMIT_MS=200` — интервал очереди каждого адаптера. Для реального Content установите минимум 600 мс согласно [документации](https://dev.wildberries.ru/docs/openapi/item-management). `WB_FULLSTATS_COOLDOWN_SECONDS=3600`, `WB_MEDIA_COOLDOWN_SECONDS=1800`, `WB_REQUEST_TIMEOUT_MS=15000`. Очереди и cooldown хранятся в памяти одного процесса, сбрасываются при рестарте. При горизонтальном масштабировании нужен общий лимитер. Повторы: максимум три попытки, задержка 1/2 секунды, Retry-After и cooldown имеют приоритет. Долгий cooldown задерживает очередь соответствующего адаптера. Логи содержат метод, путь без query, статус и длительность; тела и заголовки не записываются.

Promotion поддерживает GET `/adv/v1/promotion/count` и GET `/adv/v3/fullstats` (1–50 кампаний, до 31 дня). v3 помечен WB устаревшим; перед его отключением требуется переход на v4 с новой структурой ответа: [документация](https://dev.wildberries.ru/docs/openapi/promotion). Интерфейс saveMedia объявлен, вызов возвращает WB_NOT_IMPLEMENTED до шага 3; запросов записи в WB нет.

API товаров: GET `/api/products?search=&page=&limit=`, GET `/api/products/:id` требуют products:view; POST `/api/products` с `{ "nm_id": "100000003" }` и POST `/api/products/:id/refresh` требуют edit. WB-ошибки дают 404/502/503 и не создают пустых записей. Поиск по nm_id, названию и артикулу; устаревшие более суток данные отмечаются в интерфейсе. Откат последней миграции: `docker compose exec api npx typeorm migration:revert -d apps/api/dist/data-source.js` (удаляет таблицу товаров).
