import "dotenv/config";
import mongoose from "mongoose";
import { fetch } from "undici";
import { Product } from "./models/Product.js";

const cfg = {
  mongoUri: process.env.MONGO_URI || "mongodb://localhost:27017/kaspi_phoneparsing",
  productUrl: process.env.KASPI_PRODUCT_URL || "https://kaspi.kz/yml/product-view/product",
  offersUrl: process.env.KASPI_OFFERS_URL || "https://kaspi.kz/yml/offer-view/offers",
  text: process.env.KASPI_TEXT || "Samsung Galaxy",
  zone: process.env.KASPI_ZONE || "Magnum_ZONE1",
  city: process.env.KASPI_CITY || "750000000",
  cookies: process.env.KASPI_COOKIE || "",
  requestTimeoutMs: Number(process.env.REQUEST_TIMEOUT_MS || 15000),
  requestDelayMs: Number(process.env.REQUEST_DELAY_MS || 500),
  telegramToken: process.env.TELEGRAM_BOT_TOKEN || "",
  telegramChatId: process.env.TELEGRAM_CHAT_ID || "",
  maxItems: Number(process.env.WATCH_MAX_ITEMS || 0),
  maxNotifications: Number(process.env.WATCH_MAX_NOTIFICATIONS || 0),
  telegramMinIntervalMs: Number(process.env.TELEGRAM_MIN_INTERVAL_MS || 1100),
  defaultMerchantIds: (process.env.DEFAULT_MERCHANT_IDS || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean),
  offersUseById: String(process.env.OFFERS_USE_BY_ID || "").toLowerCase() === "true"
};

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function buildHeaders(referer) {
  const headers = {
    Accept: "application/json, text/*",
    "Accept-Language": "en-US,en;q=0.9",
    "Content-Type": "application/json; charset=UTF-8",
    "User-Agent": "Mozilla/5.0",
    "X-KS-City": cfg.city,
    "X-Description-Enabled": "true",
    Origin: "https://kaspi.kz",
    Referer: referer || `https://kaspi.kz/shop/search/?text=${encodeURIComponent(cfg.text)}`
  };
  if (cfg.cookies) headers.Cookie = cfg.cookies;
  return headers;
}

function buildShopReferer(link) {
  if (!link) return null;
  try {
    const url = new URL(link, "https://kaspi.kz");
    const path = url.pathname.startsWith("/shop/")
      ? url.pathname
      : `/shop${url.pathname}`;
    return `https://kaspi.kz${path}${url.search}`;
  } catch {
    return null;
  }
}

async function fetchJson(url, options = {}) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), cfg.requestTimeoutMs);
  try {
    const res = await fetch(url, { ...options, signal: controller.signal });
    const text = await res.text();
    if (!res.ok) {
      const err = new Error(`HTTP ${res.status}`);
      err.status = res.status;
      err.body = text.slice(0, 500);
      throw err;
    }
    try {
      return JSON.parse(text);
    } catch {
      return null;
    }
  } finally {
    clearTimeout(timeout);
  }
}

function extractFirstItem(payload) {
  const data = payload?.data;
  if (Array.isArray(data)) return data[0] || null;
  if (data?.cards?.length) return data.cards[0];
  return null;
}

async function fetchProduct(code, refererLink) {
  const url = `${cfg.productUrl}?code=${encodeURIComponent(code)}&c=${cfg.city}`;
  const referer = buildShopReferer(refererLink) || undefined;
  let headers = buildHeaders(referer);
  try {
    const payload = await fetchJson(url, { headers });
    return extractFirstItem(payload);
  } catch (err) {
    if (err && err.status === 403 && refererLink && !refererLink.includes("/shop/")) {
      const altRef = buildShopReferer(refererLink);
      if (altRef) {
        headers = buildHeaders(altRef);
        const payload = await fetchJson(url, { headers });
        return extractFirstItem(payload);
      }
    }
    throw err;
  }
}

function extractOffers(payload) {
  if (!payload) return [];
  if (Array.isArray(payload)) return payload;
  if (Array.isArray(payload.data)) return payload.data;
  if (Array.isArray(payload.offers)) return payload.offers;
  if (Array.isArray(payload.data?.offers)) return payload.data.offers;
  if (Array.isArray(payload.data?.items)) return payload.data.items;
  return [];
}

function buildOfferLink(baseLink, merchantId) {
  if (!baseLink) return null;
  if (!merchantId) return baseLink;
  try {
    const url = new URL(baseLink, "https://kaspi.kz");
    if (!url.searchParams.has("merchantId")) {
      url.searchParams.set("merchantId", String(merchantId));
    }
    return url.toString();
  } catch {
    return baseLink;
  }
}

function normalizeOffers(offers, product) {
  return offers
    .map((o) => {
      const price = o.price ?? o.unitSalePrice ?? o.unitPrice ?? o.offerPrice ?? null;
      const merchantId = o.merchantId ?? o.merchant?.id ?? o.merchantUID ?? null;
      const link = o.shopLink
        ? `https://kaspi.kz${o.shopLink}`
        : buildOfferLink(product.shopLink ? `https://kaspi.kz${product.shopLink}` : null, merchantId);
      return { price, merchantId, link };
    })
    .filter((o) => o.price && o.link);
}

async function fetchOffersById(product) {
  const url = `${cfg.offersUrl}/${encodeURIComponent(product.id)}`;
  const referer = product.shopLink
    ? buildShopReferer(`https://kaspi.kz${product.shopLink}`)
    : undefined;
  const headers = buildHeaders(referer);
  const body = {
    cityId: String(cfg.city),
    id: String(product.id),
    merchantUID: [],
    limit: 50,
    page: 0,
    product: {
      brand: product.brand || "",
      categoryCodes: product.categoryCodes || [],
      baseProductCodes: product.baseProductCodes || [],
      groups: product.groups ?? null,
      productSeries: product.productSeries || []
    },
    sortOption: "PRICE",
    highRating: null,
    searchText: null,
    isExcellentMerchant: false,
    zoneId: [cfg.zone],
    installationId: "-1"
  };

  const payload = await fetchJson(url, {
    method: "POST",
    headers,
    body: JSON.stringify(body)
  });

  const offers = extractOffers(payload);
  return normalizeOffers(offers, product);
}

async function fetchOffersByEntries(product, merchantIds) {
  const url = `${cfg.offersUrl}`;
  const referer = product.shopLink
    ? buildShopReferer(`https://kaspi.kz${product.shopLink}`)
    : undefined;
  const headers = buildHeaders(referer);
  const entries = merchantIds.map((m) => ({ sku: String(product.id), merchantId: String(m) }));
  const body = {
    cityId: String(cfg.city),
    entries,
    options: ["PRICE"],
    zoneId: [cfg.zone]
  };
  const payload = await fetchJson(url, {
    method: "POST",
    headers,
    body: JSON.stringify(body)
  });
  const offers = extractOffers(payload);
  return normalizeOffers(offers, product);
}

async function fetchTopOffers(product, cachedMerchantIds) {
  const ids = (cachedMerchantIds && cachedMerchantIds.length)
    ? cachedMerchantIds
    : cfg.defaultMerchantIds;

  if (ids && ids.length) {
    const offers = await fetchOffersByEntries(product, ids);
    return offers.sort((a, b) => a.price - b.price).slice(0, 5);
  }

  if (cfg.offersUseById) {
    const offers = await fetchOffersById(product);
    return offers.sort((a, b) => a.price - b.price).slice(0, 5);
  }

  return [];
}

function parseTitleParts(title) {
  if (!title) return { model: "", memory: "", color: "" };
  const clean = title.split("+")[0].trim();
  const memMatch = clean.match(/(\d+)\s*ГБ\s*\/\s*(\d+)\s*ГБ/i);
  let model = clean;
  let memory = "";
  let color = "";

  if (memMatch) {
    memory = `${memMatch[1]}/${memMatch[2]} ГБ`;
    const before = clean.slice(0, memMatch.index).trim();
    const after = clean.slice(memMatch.index + memMatch[0].length).trim();
    model = before || clean;
    color = after || "";
  }

  return { model, memory, color };
}

function formatPrice(value) {
  if (typeof value !== "number") return "";
  return `${value.toLocaleString("ru-RU")} ₸`;
}

let lastTelegramAt = 0;

async function sendTelegram(text) {
  if (!cfg.telegramToken || !cfg.telegramChatId) {
    throw new Error("TELEGRAM_BOT_TOKEN or TELEGRAM_CHAT_ID not set");
  }
  const url = `https://api.telegram.org/bot${cfg.telegramToken}/sendMessage`;
  const body = {
    chat_id: cfg.telegramChatId,
    text,
    disable_web_page_preview: true
  };
  const now = Date.now();
  const waitMs = Math.max(0, cfg.telegramMinIntervalMs - (now - lastTelegramAt));
  if (waitMs) await sleep(waitMs);

  for (let attempt = 0; attempt < 5; attempt += 1) {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body)
    });
    if (res.ok) {
      lastTelegramAt = Date.now();
      return;
    }
    const msg = await res.text();
    if (res.status === 429) {
      let retryAfter = 0;
      try {
        const parsed = JSON.parse(msg);
        retryAfter = Number(parsed?.parameters?.retry_after || 0);
      } catch {
        retryAfter = 0;
      }
      const delay = Math.max(retryAfter * 1000, cfg.telegramMinIntervalMs);
      await sleep(delay);
      continue;
    }
    throw new Error(`Telegram error ${res.status}: ${msg.slice(0, 200)}`);
  }
  throw new Error("Telegram error 429: too many retries");
}

async function run() {
  await mongoose.connect(cfg.mongoUri);

  const cursor = Product.find({}).cursor();
  let processed = 0;
  let notified = 0;

  for await (const doc of cursor) {
    if (cfg.maxItems && processed >= cfg.maxItems) break;
    processed += 1;

    let product;
    try {
      product = await fetchProduct(doc.id, doc.link);
    } catch (err) {
      console.error(`product error for ${doc.id}:`, err.message);
      await sleep(cfg.requestDelayMs);
      continue;
    }
    if (!product) {
      await sleep(cfg.requestDelayMs);
      continue;
    }

    const newPrice = product.unitSalePrice ?? product.unitPrice ?? null;
    const oldPrice = doc.price ?? null;

    let notify = false;
    if (newPrice && oldPrice && newPrice < oldPrice) {
      if (!doc.lastNotifiedPrice || newPrice < doc.lastNotifiedPrice) {
        notify = true;
      }
    }

    if (notify) {
      const title = product.title || doc.title || "";
      const { model, memory, color } = parseTitleParts(title);
      let offers = [];
      try {
        offers = await fetchTopOffers(product, doc.merchantIds || []);
      } catch (err) {
        console.error(`offers error for ${doc.id}:`, err.message);
        offers = [];
      }

      if (!doc.merchantIds || doc.merchantIds.length === 0) {
        const merchantIds = [
          ...new Set(
            offers
              .map((o) => o.merchantId)
              .filter(Boolean)
              .map(String)
          )
        ];
        if (merchantIds.length) {
          await Product.updateOne({ id: doc.id }, { $set: { merchantIds } });
          doc.merchantIds = merchantIds;
        }
      }

      const lines = [];
      lines.push("Цена снизилась!");
      if (model) lines.push(`Модель: ${model}`);
      if (memory) lines.push(`Память: ${memory}`);
      if (color) lines.push(`Цвет: ${color}`);
      if (oldPrice) lines.push(`Старая цена: ${formatPrice(oldPrice)}`);
      if (newPrice) lines.push(`Новая цена: ${formatPrice(newPrice)}`);
      if (product.shopLink) lines.push(`Товар: https://kaspi.kz${product.shopLink}`);

      if (offers.length) {
        lines.push("Топ-5 по цене:");
        offers.forEach((o, i) => {
          lines.push(`${i + 1}) ${o.link}`);
        });
      } else {
        lines.push("Топ-5 по цене: недоступен");
      }

      await sendTelegram(lines.join("\n"));
      notified += 1;
      if (cfg.maxNotifications && notified >= cfg.maxNotifications) {
        console.log(`notification limit reached: ${notified}`);
        break;
      }
    }

    await Product.updateOne(
      { id: doc.id },
      {
        $set: {
          title: product.title ?? doc.title,
          brand: product.brand ?? doc.brand,
          categoryId: product.categoryId ?? doc.categoryId,
          price: newPrice ?? doc.price,
          priceFormatted: product.priceFormatted ?? doc.priceFormatted,
          link: product.shopLink ? `https://kaspi.kz${product.shopLink}` : doc.link,
          fetchedAt: new Date(),
          lastNotifiedPrice: notify ? newPrice : doc.lastNotifiedPrice,
          merchantIds: doc.merchantIds || []
        }
      }
    );

    await sleep(cfg.requestDelayMs);
  }

  await mongoose.disconnect();
  console.log("watch done");
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
