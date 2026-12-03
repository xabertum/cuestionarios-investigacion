(function () {
  const root = document.getElementById("app");
  const KEY = "admin_token";

  function getToken() {
    try {
      const t = JSON.parse(sessionStorage.getItem(KEY) || "null");
      if (t && t.expires > Date.now()) return t;
    } catch (e) {}
    sessionStorage.removeItem(KEY);
    return null;
  }

  function logout() { sessionStorage.removeItem(KEY); renderLogin(); }

  function renderLogin(message) {
    const err = el("p", { class: "error-text", role: "alert", text: message || "" });
    const user = el("input", { id: "user", autocomplete: "username", required: true });
    const pass = el("input", { id: "pass", type: "password", autocomplete: "current-password", required: true });
    const btn = el("button", { class: "btn primary", type: "submit", text: "Entrar" });
    const f = el("form", { class: "card narrow", onsubmit: async e => {
      e.preventDefault();
      btn.disabled = true; btn.textContent = "Comprobando…"; err.textContent = "";
      try {
        const r = await api({ action: "login", user: user.value.trim(), pass: pass.value });
        sessionStorage.setItem(KEY, JSON.stringify({ token: r.token, expires: r.expires, user: r.user }));
        renderPanel();
      } catch (ex) {
        err.textContent = ex.message;
        btn.disabled = false; btn.textContent = "Entrar";
        pass.value = ""; pass.focus();
      }
    } }, [
      el("h1", { text: "Administración" }),
      el("label", { for: "user", text: "Usuario" }), user,
      el("label", { for: "pass", text: "Contraseña" }), pass,
      err, btn
    ]);
    root.replaceChildren(f);
    user.focus();
  }

  async function renderPanel() {
    const t = getToken();
    if (!t) return renderLogin();

    const sep = el("select", { id: "sep" }, [
      el("option", { value: ";", text: "Punto y coma ( ; ) — Excel en español" }),
      el("option", { value: ",", text: "Coma ( , ) — R, Python, SPSS, Excel en inglés" })
    ]);
    try { sep.value = localStorage.getItem("csv_sep") || ";"; } catch (e) {}
    sep.onchange = () => { try { localStorage.setItem("csv_sep", sep.value); } catch (e) {} };

    const status = el("p", { class: "muted", role: "status", text: "Cargando formularios…" });
    const tableWrap = el("div");
    root.replaceChildren(el("div", { class: "card" }, [
      el("div", { class: "admin-head" }, [
        el("h1", { text: "Respuestas" }),
        el("div", {}, [
          el("span", { class: "muted", text: t.user + " · " }),
          el("button", { class: "btn small", type: "button", text: "Actualizar", onclick: renderPanel }), " ",
          el("button", { class: "btn small", type: "button", text: "Salir", onclick: logout })
        ])
      ]),
      el("label", { for: "sep", text: "Separador del CSV" }), sep,
      status, tableWrap
    ]));

    let registry = [];
    try { registry = await (await fetch("forms/forms.json", { cache: "no-cache" })).json(); } catch (e) {}
    const titles = Object.fromEntries(registry.map(f => [f.id, f.title]));

    let data;
    try { data = await api({ action: "list", token: t.token }); }
    catch (ex) {
      if (/autorizado|caducada/i.test(ex.message)) { sessionStorage.removeItem(KEY); return renderLogin(ex.message); }
      status.className = "error-text"; status.textContent = ex.message; return;
    }

    // Formularios publicados sin respuestas todavía también se muestran
    const byId = Object.fromEntries(data.forms.map(f => [f.id, f]));
    registry.forEach(r => { if (!byId[r.id]) byId[r.id] = { id: r.id, responses: 0, last: "" }; });
    const rows = Object.values(byId).sort((a, b) => a.id.localeCompare(b.id));

    if (!rows.length) { status.textContent = "Todavía no hay formularios ni respuestas."; return; }
    status.textContent = "";

    const tbody = el("tbody");
    rows.forEach(f => {
      const btn = el("button", { class: "btn small primary", type: "button", text: "Descargar CSV", disabled: !f.responses });
      btn.onclick = () => download(f.id, btn);
      const link = location.href.replace(/admin\.html.*$/, "") + "form.html?f=" + encodeURIComponent(f.id);
      tbody.append(el("tr", {}, [
        el("td", {}, [el("strong", { text: titles[f.id] || f.id }), el("br"),
          el("a", { href: link, target: "_blank", rel: "noopener", class: "muted small", text: f.id })]),
        el("td", { class: "num", text: String(f.responses) }),
        el("td", { text: f.last ? new Date(f.last).toLocaleString("es-ES") : "—" }),
        el("td", {}, [btn])
      ]));
    });
    tableWrap.append(el("div", { class: "table-wrap" }, [el("table", {}, [
      el("thead", {}, [el("tr", {}, ["Formulario", "Respuestas", "Última respuesta", ""].map(h => el("th", { text: h })))]),
      tbody
    ])]));

    async function download(id, btn) {
      const label = btn.textContent;
      btn.disabled = true; btn.textContent = "Generando…";
      try {
        const r = await api({ action: "export", form: id, sep: sep.value, token: getToken()?.token });
        // BOM para que Excel reconozca UTF-8 (tildes, ñ)
        const blob = new Blob(["﻿" + r.csv], { type: "text/csv;charset=utf-8" });
        const a = el("a", { href: URL.createObjectURL(blob), download: r.filename });
        document.body.append(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(a.href), 2000);
      } catch (ex) {
        if (/autorizado|caducada/i.test(ex.message)) { sessionStorage.removeItem(KEY); return renderLogin(ex.message); }
        alert(ex.message);
      } finally { btn.disabled = false; btn.textContent = label; }
    }
  }

  if (!(window.APP_CONFIG || {}).API_URL) {
    root.replaceChildren(el("div", { class: "card notice warn" }, [el("p", { text: "Configura API_URL en assets/config.js para usar el panel." })]));
  } else {
    getToken() ? renderPanel() : renderLogin();
  }
})();
