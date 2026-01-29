import "dotenv/config";
import mongoose from "mongoose";
import { fetch } from "undici";
import { Product } from "./models/Product.js";

const cfg = {
  mongoUri: process.env.MONGO_URI || "mongodb://localhost:27017/kaspi_phoneparsing",
  filtersUrl: process.env.KASPI_FILTERS_URL || "https://kaspi.kz/yml/product-view/pl/filters",
  resultsUrl: process.env.KASPI_RESULTS_URL || "https://kaspi.kz/yml/product-view/pl/results",
  text: process.env.KASPI_TEXT || "Samsung Galaxy",
  zone: process.env.KASPI_ZONE || "Magnum_ZONE1",
  city: process.env.KASPI_CITY || "750000000",
  cookies: process.env.KASPI_COOKIE || "",
  brand: process.env.FILTER_BRAND || "Samsung",
  categoryId: process.env.FILTER_CATEGORY_ID || "00003",
  maxPages: Number(process.env.MAX_PAGES || 0),
  pageDelayMs: Number(process.env.PAGE_DELAY_MS || 800),
  requestTimeoutMs: Number(process.env.REQUEST_TIMEOUT_MS || 15000)
};

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function buildHeaders() {
  const headers = {
    Accept: "application/json, text/*",
    "User-Agent": "Mozilla/5.0",
    "X-KS-City": cfg.city,
    "X-Description-Enabled": "true",
    Referer: `https://kaspi.kz/shop/search/?text=${encodeURIComponent(cfg.text)}`
  };
  if (cfg.cookies) headers.Cookie = cfg.cookies;
  return headers;
}

function buildUrl(page) {
  const params = new URLSearchParams({
    text: cfg.text,
    page: String(page),
    all: "false",
    fl: "true",
    ui: "d",
    q: `:availableInZones:${cfg.zone}`,
    i: "-1",
    c: cfg.city
  });
  return `${cfg.resultsUrl}?${params.toString()}`;
}

function mapCard(card) {
  const merchantName =
    card?.bestMerchant?.displayName ||
    card?.bestMerchant?.name ||
    card?.majorMerchants?.[0]?.displayName ||
    card?.majorMerchants?.[0]?.name ||
    null;
  return {
    id: card.id,
    title: card.title,
    brand: card.brand,
    categoryId: card.categoryId,
    price: card.unitSalePrice ?? card.unitPrice ?? null,
    priceFormatted: card.priceFormatted ?? null,
    link: card.shopLink ? `https://kaspi.kz${card.shopLink}` : null,
    images: (card.previewImages || [])
      .map((i) => i.large || i.medium || i.small)
      .filter(Boolean),
    merchantName,
    createdTime: card.createdTime ? new Date(card.createdTime) : null,
    fetchedAt: new Date(),
    raw: card
  };
}

function extractCards(payload) {
  if (!payload) return [];
  const data = payload.data;
  if (Array.isArray(data)) return data;
  return data?.cards || [];
}

async function fetchMeta(headers) {
  const params = new URLSearchParams({
    text: cfg.text,
    page: "0",
    all: "false",
    fl: "true",
    ui: "d",
    q: `:availableInZones:${cfg.zone}`,
    i: "-1",
    c: cfg.city
  });
  const url = `${cfg.filtersUrl}?${params.toString()}`;
  const payload = await fetchJson(url, headers);
  const data = payload?.data || {};
  return { limit: data.limit || null, total: data.total || null };
}

async function fetchJson(url, headers) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), cfg.requestTimeoutMs);
  try {
    const res = await fetch(url, { headers, signal: controller.signal });
    if (!res.ok) {
      let body = "";
      try {
        body = await res.text();
      } catch {
        body = "";
      }
      const err = new Error(`HTTP ${res.status}`);
      err.status = res.status;
      err.body = body.slice(0, 500);
      throw err;
    }
    return await res.json();
  } finally {
    clearTimeout(timeout);
  }
}

async function upsertProducts(docs) {
  if (!docs.length) return { matched: 0, upserted: 0 };
  const bulk = docs.map((d) => ({
    updateOne: {
      filter: { id: d.id },
      update: { $set: d },
      upsert: true
    }
  }));
  const res = await Product.bulkWrite(bulk);
  return { matched: res.matchedCount || 0, upserted: res.upsertedCount || 0 };
}

async function run() {
  await mongoose.connect(cfg.mongoUri);

  const headers = buildHeaders();
  try {
    const meta = await fetchMeta(headers);
    if (meta.total && meta.limit) {
      const pages = Math.ceil(meta.total / meta.limit);
      console.log(`total=${meta.total} limit=${meta.limit} pages≈${pages}`);
    }
  } catch {
    console.warn("meta fetch failed, continue without total/pages");
  }
  let page = 0;
  let totalSaved = 0;

  for (;;) {
    if (cfg.maxPages && page >= cfg.maxPages) break;

    const url = buildUrl(page);
    let data;
    try {
      data = await fetchJson(url, headers);
    } catch (err) {
      if (err && err.status === 400) {
        console.warn(`page ${page} stopped: HTTP 400 (end of results)`);
        break;
      }
      if (err && err.body) {
        console.error(`page ${page} error body:`, err.body);
      }
      throw err;
    }
    const cards = extractCards(data);

    if (cards.length === 0) break;

    const docs = cards
      .filter((c) => (!cfg.brand || c.brand === cfg.brand))
      .filter((c) => (!cfg.categoryId || c.categoryId === cfg.categoryId))
      .map(mapCard);

    const res = await upsertProducts(docs);
    totalSaved += docs.length;

    console.log(`page ${page} cards=${cards.length} saved=${docs.length} upserted=${res.upserted}`);

    page += 1;
    await sleep(cfg.pageDelayMs);
  }

  console.log(`done. totalSaved=${totalSaved}`);
  await mongoose.disconnect();
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
