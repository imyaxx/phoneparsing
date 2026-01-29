# phoneparsing

Парсер Kaspi + мониторинг цен (Node.js + MongoDB + Telegram).

## Установка

```bash
npm install
cp .env.example .env
```

Заполни `.env` своими значениями.

## Парсер

Запуск:

```bash
npm run parse
```

Что делает парсер:
- Берёт товары из JSON‑эндпоинта Kaspi
- Фильтрует по бренду и категории
- Сохраняет в MongoDB (upsert по `id`, без дублей)

## Мониторинг цен + Telegram

1) Создай бота через `@BotFather`, получи токен.  
2) Получи chat_id (например через `@userinfobot`).  
3) Заполни `.env`:

```
TELEGRAM_BOT_TOKEN=...
TELEGRAM_CHAT_ID=...
```

Запуск мониторинга:

```bash
npm run watch
```

Монитор работает постоянно. Остановить — `Ctrl+C`.

## Топ по цене (офферы)

Kaspi может блокировать запросы офферов (403). Для стабильной работы используется Playwright.

Установить браузер:

```bash
npx playwright install chromium
```

Включить в `.env`:

```
PLAYWRIGHT_ENABLED=true
PLAYWRIGHT_HEADLESS=true
PLAYWRIGHT_TIMEOUT_MS=20000
```

Если нужно, можно задать список магазинов (merchantId), по которым строится «Топ по цене»:

```
DEFAULT_MERCHANT_IDS=10843008,Salem,Sulpak,2175000,3101017,133445566,SuperPrice,Kerimbaeva
```

Если офферы не найдены — в уведомлении остаётся только ссылка на товар.

## Полезные переменные `.env`

```
MONGO_URI=mongodb://localhost:27017/kaspi_phoneparsing
KASPI_TEXT=Samsung Galaxy
KASPI_ZONE=Magnum_ZONE1
KASPI_CITY=750000000
KASPI_COOKIE=...

FILTER_BRAND=Samsung
FILTER_CATEGORY_ID=00003

REQUEST_TIMEOUT_MS=15000
REQUEST_DELAY_MS=500
WATCH_LOOP_DELAY_MS=300000
```

## Кратко о работе

- Парсер: `product-view/pl/results`
- Актуальная цена: `product-view/product?code=...`
- Офферы/«Топ по цене»: `offer-view/offers`
- Данные хранятся в MongoDB (коллекция `products`)
