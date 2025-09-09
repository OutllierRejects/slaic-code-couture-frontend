// src/api/shopping.js

// ---- Base URL (no trailing slash) ------------------------------------------
export const API_BASE = (import.meta.env.VITE_API_BASE || "http://localhost:8000")
  .replace(/\/+$/, "");

// ---- Internal helpers ------------------------------------------------------
function toQS(query) {
  if (!query) return "";
  const usp = new URLSearchParams();
  for (const [k, v] of Object.entries(query)) {
    if (v === undefined || v === null) continue;
    if (Array.isArray(v)) v.forEach((vv) => usp.append(k, vv));
    else usp.append(k, String(v));
  }
  const s = usp.toString();
  return s ? `?${s}` : "";
}

/** Generic JSON request helper with timeout + FormData support */
async function request(
  path,
  { method = "GET", body, headers, query, credentials } = {},
  timeoutMs = 20000
) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const url = `${API_BASE}${path}${toQS(query)}`;
    const isForm = body instanceof FormData;

    const res = await fetch(url, {
      method,
      headers: {
        ...(isForm ? {} : { "Content-Type": "application/json" }),
        ...headers,
      },
      body: isForm ? body : body ? JSON.stringify(body) : undefined,
      signal: controller.signal,
      credentials: credentials ?? "same-origin",
    });

    const txt = await res.text();
    let json;
    try {
      json = txt ? JSON.parse(txt) : null;
    } catch {
      json = { raw: txt };
    }

    if (!res.ok) {
      const msg = json?.message || json?.detail || json?.error || `HTTP ${res.status}`;
      const err = new Error(msg);
      err.status = res.status;
      err.payload = json;
      throw err;
    }
    return json;
  } catch (e) {
    if (e?.name === "AbortError") {
      const err = new Error("Request timed out");
      err.aborted = true;
      throw err;
    }
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

// ---- FastAPI endpoints ------------------------------------------------------

// POST /chat/text -> { ...result }
export function processText({ text, items } = {}) {
  return request("/chat/text", { method: "POST", body: { text, items } });
}

// POST /chat/image (multipart/form-data) -> { ...result }
export function processImage(file) {
  const fd = new FormData();
  fd.append("file", file);
  return request("/chat/image", { method: "POST", body: fd });
}

// POST /chat/execute -> { ...result }
export function executeOrder(plan) {
  return request("/chat/execute", { method: "POST", body: { plan } });
}

// Optional health check (make sure backend has /chat/health)
export function apiHealth() {
  return request("/chat/health");
}

// ---- Normalizers / client helpers ------------------------------------------

export function normalizeToSupplierCards(data) {
  const candidates =
    (data && typeof data === "object" && (data.suppliers || data.results || data.data)) ||
    (Array.isArray(data) ? data : null);

  if (!Array.isArray(candidates)) return [];

  return candidates.map((s, i) => {
    const price = s.price ?? {};
    const lead = s.lead_time ?? {};
    const resp = s.responseHours ?? {};

    return {
      id: s.id ?? `${i}`,
      name: s.name ?? s.title ?? s.company ?? "Unknown Supplier",
      rating: toNum(s.rating ?? s.score ?? 0),

      city: s.city ?? s.location?.city ?? "—",
      country: s.country ?? s.location?.country ?? "—",

      priceMin: toNum(s.priceMin ?? price.min ?? s.minPrice ?? 0),
      priceMax: toNum(s.priceMax ?? price.max ?? s.maxPrice ?? 0),

      leadMin: toNum(s.leadMin ?? lead.min ?? s.leadMinDays ?? 0),
      leadMax: toNum(s.leadMax ?? lead.max ?? s.leadMaxDays ?? 0),

      respMinH: toNum(s.respMinH ?? resp.min ?? 0),
      respMaxH: toNum(s.respMaxH ?? resp.max ?? 0),

      moq: toNum(s.moq ?? s.minimum_order ?? s.minimum_order_quantity ?? 0),
      certs: toArr(s.certs ?? s.certifications),
      specs: toArr(s.specs ?? s.specialties),
    };
  });
}

function toNum(v) {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}
function toArr(v) {
  if (!v) return [];
  if (Array.isArray(v)) return v.filter(Boolean).map(String);
  return String(v)
    .split(/[,|]/)
    .map((s) => s.trim())
    .filter(Boolean);
}

// Convenience search function (optional)
export async function searchSuppliers(query, filters, sort) {
  try {
    const res = await processText({ text: query });
    const list = normalizeToSupplierCards(res);
    if (!Array.isArray(list)) return [];

    const out = [...list];

    // filters
    if (filters?.country && String(filters.country).toLowerCase() !== "all") {
      const want = String(filters.country).toLowerCase();
      for (let i = out.length - 1; i >= 0; i--) {
        if (String(out[i].country).toLowerCase() !== want) out.splice(i, 1);
      }
    }
    if (filters?.priceMin) {
      const min = Number(filters.priceMin) || 0;
      for (let i = out.length - 1; i >= 0; i--) {
        if ((out[i].priceMin ?? 0) < min) out.splice(i, 1);
      }
    }
    if (filters?.priceMax) {
      const max = Number(filters.priceMax) || Infinity;
      for (let i = out.length - 1; i >= 0; i--) {
        if ((out[i].priceMax ?? 0) > max) out.splice(i, 1);
      }
    }
    if (filters?.moqMax) {
      const mm = Number(filters.moqMax) || Infinity;
      for (let i = out.length - 1; i >= 0; i--) {
        if ((out[i].moq ?? 0) > mm) out.splice(i, 1);
      }
    }

    // sorting
    if (sort?.by === "rating") {
      out.sort((a, b) => (sort.dir === "asc" ? a.rating - b.rating : b.rating - a.rating));
    } else if (sort?.by === "price") {
      out.sort((a, b) =>
        sort.dir === "asc"
          ? (a.priceMin ?? 0) - (b.priceMin ?? 0)
          : (b.priceMin ?? 0) - (a.priceMin ?? 0)
      );
    } else if (sort?.by === "lead") {
      out.sort((a, b) =>
        sort.dir === "asc" ? (a.leadMin ?? 0) - (b.leadMin ?? 0) : (b.leadMin ?? 0) - (a.leadMin ?? 0)
      );
    }

    return out;
  } catch (err) {
    console.error("[api/shopping.searchSuppliers] error:", err);
    return [];
  }
}

export default {
  API_BASE,
  request,
  processText,
  processImage,
  executeOrder,
  apiHealth,
  normalizeToSupplierCards,
  searchSuppliers,
};
