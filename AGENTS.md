# БАНК ПИВА

## Стек и структура
- Стек: Node.js 24+ (CommonJS), Express 5, Multer, встроенный `node:sqlite` (`DatabaseSync`), ванильный HTML/CSS/ES-модули (без сборщика).
- Точки входа: `server.js` (`createApp`, HTTP + SSE `/api/events`), `public/index.html` (SPA), `public/js/{app,utils,newyear,exchange}.js`, `public/css/{styles,newyear,exchange}.css`, `lib/{store,auth,scanner}.js`, `tests/api.test.js`.
- Шрифты и графика: локальные `public/assets/fonts/{Oswald,Inter}.ttf`, растровые PNG (`beer-can-hero.png`, `beer-crate.png`, `mascot-poster.png`) и SVG (`santa-hat.svg`, `ny-garland.svg`).
- Не читать целиком в контекст: `node_modules/`, `uploads/`, `data/.session-secret`, `data/db.json`, `Bank-Piva-original.zip`.

## Команды (проверенные)
- Установка: `npm install`
- Запуск локально: `npm start` (`http://localhost:3000`, `node --no-warnings=ExperimentalWarning server.js`)
- Разработка (watch): `npm run dev`
- Тесты: `npm test` (`node --no-warnings=ExperimentalWarning --test tests/*.test.js`)
- Сборка / линт: отсутствуют (zero-build статика).

## Правила проекта
- Бэкенд, схему SQLite (`data/bank.sqlite3`) и хранение заявок/файлов (`uploads/`) не менять при UI/прайс-правках.
- Публичный `/api/state` и вкладки для студентов — минимализм без кулис (`contact`, `scanSummaries`, `fileCount`, `paid`, `storedName` видны только в `#admin`).
- Мутирующие запросы `/api/admin/*` требуют заголовок `X-Bank: 1` (CSRF), тот же `Origin` и `revision` для `PATCH` (`409` при конфликте).
- `[hidden] { display: none !important; }` обязателен глобально — ранее `display: inline-block` ломал скрытие `.intake-pill`.
- Для `express` `res.sendFile` указывать `{ root: path.join(__dirname, 'public') }`, иначе точка в пути `.gemini` триггерит отказ dotfiles.
- Поддерживать `prefers-reduced-motion: reduce` во всех анимациях (снег, гирлянды, шары, график курса).
- Пароли, `data/.session-secret`, `uploads/` и реальные контакты не выводить и не коммитить.

## Проверка результата
- `npm test` (все тесты зелёные) + живая проверка `http://localhost:3000` на десктопе (`1280×900`) и мобайле (`390×844`) через Chrome DevTools / `/browser`: `0` ошибок в консоли, `0` неудачных запросов, нет горизонтального скролла.
