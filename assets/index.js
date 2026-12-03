(function () {
  const root = document.getElementById("app");
  document.title = (window.APP_CONFIG || {}).SITE_TITLE || "Cuestionarios";
  fetch("forms/forms.json", { cache: "no-cache" }).then(r => r.json()).then(list => {
    const active = list.filter(f => f.active !== false);
    const ul = el("ul", { class: "form-list" });
    active.forEach(f => ul.append(el("li", {}, [el("a", { href: "form.html?f=" + encodeURIComponent(f.id), text: f.title })])));
    root.replaceChildren(el("div", { class: "card" }, [
      el("h1", { text: document.title }),
      active.length ? ul : el("p", { class: "muted", text: "No hay cuestionarios activos en este momento." })
    ]));
  }).catch(() => root.replaceChildren(el("p", { class: "error-text", text: "No se pudo cargar la lista de cuestionarios." })));
})();
