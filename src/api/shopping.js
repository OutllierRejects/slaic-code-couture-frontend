// Base URL from env or fallback to localhost
export const API_BASE = (import.meta.env.VITE_API_BASE || "http://localhost:8000").replace(/\/+$/, "");

// Helper to handle query params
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
async function request(path, { method = "GET", body, headers, query } = {}, timeoutMs = 20000) {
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
    try { json = txt ? JSON.parse(txt) : null; } catch { json = { raw: txt }; }

    if (!res.ok) {
      const msg = json?.message || json?.detail || `HTTP ${res.status}`;
      throw Object.assign(new Error(msg), { status: res.status, payload: json });
    }

    return json;
  } finally {
    clearTimeout(timer);
  }
}

// ---- API helpers ----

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

export default {
  API_BASE,
  request,
  processText,
  processImage,
  executeOrder,
  apiHealth,
  normalizeToSupplierCards,
  searchSuppliers
};
