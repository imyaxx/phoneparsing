# phoneparsing

Kaspi search parser (Node.js + MongoDB).

## Setup

```bash
npm install
cp .env.example .env
```

Update `.env` with your settings.

## Run

```bash
npm run parse
```

## Price Watch + Telegram

1) Create a Telegram bot via `@BotFather`, get the token.  
2) Get your chat id (you can use `@userinfobot` or read it from bot updates).  
3) Fill `.env`:

```
TELEGRAM_BOT_TOKEN=...
TELEGRAM_CHAT_ID=...
```

Run the watcher:

```bash
npm run watch
```

## Notes

- Uses the JSON endpoint you captured.
- Filters by brand and categoryId before saving.
- Saves raw card data in `raw` field for later tasks.
