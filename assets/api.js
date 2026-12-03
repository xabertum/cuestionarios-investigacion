// Llamadas al backend de Apps Script.
// Se usa Content-Type text/plain para evitar la petición CORS previa (preflight),
// que Apps Script no admite.
window.api = async function (payload) {
  const url = (window.APP_CONFIG || {}).API_URL;
  if (!url) throw new Error("API_URL no configurada en assets/config.js");
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "text/plain;charset=utf-8" },
    body: JSON.stringify(payload),
    redirect: "follow"
  });
  if (!res.ok) throw new Error("Error de red (" + res.status + ")");
  const data = await res.json();
  if (!data.ok) throw new Error(data.error || "Error desconocido");
  return data;
};

window.el = function (tag, attrs, children) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k === "class") n.className = v;
    else if (k === "text") n.textContent = v;
    else if (k.startsWith("on")) n.addEventListener(k.slice(2), v);
    else n.setAttribute(k, v === true ? "" : v);
  }
  for (const c of [].concat(children || [])) if (c) n.append(c);
  return n;
};

window.paragraphs = function (text) {
  return String(text || "").split(/\n\s*\n/).filter(Boolean).map(p => el("p", { text: p.trim() }));
};
