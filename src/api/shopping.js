// src/api/shopping.js

// ---- Base URL (no trailing slash) ------------------------------------------
export const API_BASE = (import.meta.env.VITE_API_BASE || "http://localhost:8000")
  .replace(/\/+$/, "");

// ---- Internal helpers -------------------------------------------------------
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

// Generic request with JSON + FormData support
async function request(
  path,
  { method = "GET", body, headers, query } = {},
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
    });

    const txt = await res.text();
    let json;
    try {
      json = txt ? JSON.parse(txt) : null;
    } catch {
      json = { raw: txt };
    }

    if (!res.ok) {
      const msg = json?.message || json?.detail || `HTTP ${res.status}`;
      throw Object.assign(new Error(msg), { status: res.status, payload: json });
    }

    return json;
  } finally {
    clearTimeout(timer);
  }
}

// ---- API helpers ------------------------------------------------------------

// POST /chat/text
export function processText({ text } = {}) {
  return request("/chat/text", { method: "POST", body: { text } });
}

// POST /chat/image
export function processImage(file) {
  const fd = new FormData();
  fd.append("file", file);
  return request("/chat/image", { method: "POST", body: fd });
}

// POST /chat/execute
export function executeOrder(plan) {
  return request("/chat/execute", { method: "POST", body: { plan } });
}

// GET /chat/health
export function apiHealth() {
  return request("/chat/health");
}

// ---- Normalizers / client helpers ------------------------------------------

// Normalize backend response to supplier cards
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
      rating: Number(s.rating ?? s.score ?? 0),
      city: s.city ?? s.location?.city ?? "—",
      country: s.country ?? s.location?.country ?? "—",
      priceMin: Number(s.priceMin ?? price.min ?? s.minPrice ?? 0),
      priceMax: Number(s.priceMax ?? price.max ?? s.maxPrice ?? 0),
      leadMin: Number(s.leadMin ?? lead.min ?? s.leadMinDays ?? 0),
      leadMax: Number(s.leadMax ?? lead.max ?? s.leadMaxDays ?? 0),
      respMinH: Number(s.respMinH ?? resp.min ?? 0),
      respMaxH: Number(s.respMaxH ?? resp.max ?? 0),
      moq: Number(s.moq ?? s.minimum_order ?? s.minimum_order_quantity ?? 0),
      certs: Array.isArray(s.certs ?? s.certifications) ? s.certs ?? s.certifications : [],
      specs: Array.isArray(s.specs ?? s.specialties) ? s.specs ?? s.specialties : [],
    };
  });
}

// Optional search helper
export async function searchSuppliers(query, filters, sort) {
  try {
    const res = await processText({ text: query });
    return normalizeToSupplierCards(res?.data || res);
  } catch (err) {
    console.error("[shopping.js searchSuppliers]", err);
    return [];
  }
}

// ---- Default export ---------------------------------------------------------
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

