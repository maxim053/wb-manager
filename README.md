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
