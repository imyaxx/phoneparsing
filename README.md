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

## Notes

- Uses the JSON endpoint you captured.
- Filters by brand and categoryId before saving.
- Saves raw card data in `raw` field for later tasks.
