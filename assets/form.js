(function () {
  const root = document.getElementById("app");
  const params = new URLSearchParams(location.search);
  const formId = params.get("f") || "";
  const pid = (params.get("p") || "").replace(/[^A-Za-z0-9_-]/g, "").slice(0, 40);
  const demo = !(window.APP_CONFIG || {}).API_URL;

  let form, startedAt = null;
  const answers = {};
  const required = []; // ids de preguntas obligatorias
  const draftKey = () => "draft_" + formId;

  function fail(msg) {
    root.replaceChildren(el("div", { class: "card notice error" }, [el("p", { text: msg })]));
  }

  if (!/^[a-z0-9_-]{1,40}$/.test(formId)) {
    fail("Enlace de formulario no válido.");
    return;
  }

  fetch("forms/" + formId + ".json", { cache: "no-cache" })
    .then(r => { if (!r.ok) throw new Error(); return r.json(); })
    .then(f => { form = f; document.title = f.title; renderIntro(); })
    .catch(() => fail("No se ha encontrado el formulario."));

  /* ---------- Pantalla de consentimiento ---------- */
  function renderIntro() {
    const c = form.consent;
    const box = el("div", { class: "card" }, [
      el("h1", { text: form.title }),
      ...paragraphs(form.intro),
      demo ? el("p", { class: "notice warn", text: "Modo demo: API_URL no configurada, las respuestas no se enviarán." }) : null
    ]);
    if (c) {
      box.append(
        el("fieldset", { class: "consent" }, [
          el("legend", { text: c.text }),
          el("div", { class: "consent-btns" }, [
            el("button", { class: "btn primary", type: "button", text: "Sí, acepto", onclick: () => { answers[c.id] = "Sí"; start(); } }),
            el("button", { class: "btn", type: "button", text: "No", onclick: declined })
          ])
        ])
      );
    } else {
      box.append(el("button", { class: "btn primary", type: "button", text: "Comenzar", onclick: start }));
    }
    root.replaceChildren(box);
  }

  function declined() {
    root.replaceChildren(el("div", { class: "card" }, [
      el("h1", { text: form.title }),
      el("p", { text: form.consent.declineMessage || "Gracias por tu tiempo." })
    ]));
  }

  /* ---------- Formulario ---------- */
  function start() {
    startedAt = Date.now();
    try { Object.assign(answers, JSON.parse(sessionStorage.getItem(draftKey()) || "{}")); } catch (e) {}
    if (form.consent) answers[form.consent.id] = "Sí";

    const f = el("form", { novalidate: true, onsubmit: submit });
    form.sections.forEach((s, i) => f.append(renderSection(s, i)));
    f.append(el("div", { class: "card submit-card" }, [
      el("p", { id: "submit-msg", class: "muted", role: "status" }),
      el("button", { class: "btn primary big", type: "submit", id: "submit-btn", text: "Enviar respuestas" })
    ]));

    const progress = el("div", { class: "progress", "aria-hidden": "true" }, [el("div", { class: "bar", id: "bar" })]);
    root.replaceChildren(progress, f);
    updateProgress();
    window.scrollTo(0, 0);
  }

  function renderSection(s, idx) {
    const sec = el("section", { class: "card section" }, [
      el("p", { class: "eyebrow", text: `Parte ${idx + 1} de ${form.sections.length}` }),
      el("h2", { text: s.title }),
      ...paragraphs(s.instructions)
    ]);
    if (s.scale) {
      const legend = el("ul", { class: "scale-legend" });
      for (let v = s.scale.min; v <= s.scale.max; v++) {
        const lbl = (s.scale.labels || {})[v];
        if (lbl) legend.append(el("li", {}, [el("b", { text: String(v) }), " = " + lbl]));
      }
      sec.append(legend);
    }
    if (s.stem) sec.append(el("p", { class: "stem", text: s.stem }));
    s.items.forEach((it, j) => sec.append(renderItem(it, s, j)));
    return sec;
  }

  function renderItem(it, s, j) {
    const type = it.type || (s.scale ? "scale" : "text");
    if (it.required !== false) required.push(it.id);
    const wrap = el("div", { class: "item", id: "item-" + it.id, "data-id": it.id });
    const qLabel = (text) => [el("span", { class: "qnum", "aria-hidden": "true", text: String(j + 1) }),
      el("span", { class: "qtext" }, [el("span", { class: "sr-only", text: (j + 1) + ". " }), text])];

    if (type === "scale") {
      const sc = Object.assign({}, s.scale, it.scale || {});
      const fs = el("fieldset", { class: "scale" }, [el("legend", { class: "q" }, qLabel(it.label))]);
      const row = el("div", { class: "scale-row" });
      for (let v = sc.min; v <= sc.max; v++) {
        const inputId = it.id + "_" + v;
        const input = el("input", { type: "radio", name: it.id, id: inputId, value: v, checked: answers[it.id] === v,
          onchange: () => setAnswer(it.id, v) });
        row.append(el("label", { for: inputId, class: "scale-opt", title: (sc.labels || {})[v] || "" }, [input, el("span", { text: String(v) })]));
      }
      fs.append(row);
      const lo = (sc.labels || {})[sc.min], hi = (sc.labels || {})[sc.max];
      if (lo || hi) fs.append(el("div", { class: "anchors" }, [el("span", { text: lo || "" }), el("span", { text: hi || "" })]));
      wrap.append(fs);
    } else if (type === "choice") {
      const fs = el("fieldset", { class: "choice" }, [el("legend", { class: "q" }, qLabel(it.label))]);
      const opts = el("div", { class: "choice-opts" }); fs.append(opts);
      it.options.forEach((o, k) => {
        const inputId = it.id + "_" + k;
        opts.append(el("label", { for: inputId, class: "choice-opt" }, [
          el("input", { type: "radio", name: it.id, id: inputId, value: o, checked: answers[it.id] === o, onchange: () => setAnswer(it.id, o) }),
          el("span", { text: o })
        ]));
      });
      wrap.append(fs);
    } else if (type === "number") {
      const inputId = "in_" + it.id;
      const input = el("input", { type: "number", id: inputId, inputmode: "decimal", min: it.min, max: it.max, step: it.step || "any",
        value: answers[it.id] ?? "", oninput: e => {
          const v = e.target.value === "" ? undefined : Number(e.target.value);
          setAnswer(it.id, v);
        } });
      wrap.append(el("label", { for: inputId, class: "q" }, qLabel(it.label)),
        el("div", { class: "num-row" }, [input, it.suffix ? el("span", { class: "muted", text: it.suffix }) : null]));
    } else {
      const inputId = "in_" + it.id;
      const input = el(type === "textarea" ? "textarea" : "input", { id: inputId, maxlength: 1000,
        oninput: e => setAnswer(it.id, e.target.value.trim() || undefined) });
      input.value = answers[it.id] ?? "";
      wrap.append(el("label", { for: inputId, class: "q" }, qLabel(it.label)), input);
    }
    wrap.append(el("p", { class: "err", "aria-live": "polite" }));
    wrap._def = it;
    return wrap;
  }

  function setAnswer(id, v) {
    if (v === undefined) delete answers[id]; else answers[id] = v;
    const w = document.getElementById("item-" + id);
    if (w && w.classList.contains("invalid") && validItem(w)) clearErr(w);
    try { sessionStorage.setItem(draftKey(), JSON.stringify(answers)); } catch (e) {}
    updateProgress();
  }

  function updateProgress() {
    const done = required.filter(id => answers[id] !== undefined).length;
    const bar = document.getElementById("bar");
    if (bar) bar.style.width = (required.length ? (100 * done / required.length) : 0) + "%";
  }

  function validItem(w) {
    const it = w._def, v = answers[it.id];
    if (v === undefined || v === "") return it.required === false;
    if (typeof v === "number") {
      if (Number.isNaN(v)) return false;
      if (it.min !== undefined && v < it.min) return false;
      if (it.max !== undefined && v > it.max) return false;
    }
    return true;
  }
  function clearErr(w) { w.classList.remove("invalid"); w.querySelector(".err").textContent = ""; }

  async function submit(e) {
    e.preventDefault();
    let firstBad = null;
    document.querySelectorAll(".item").forEach(w => {
      if (validItem(w)) { clearErr(w); return; }
      const it = w._def;
      w.classList.add("invalid");
      w.querySelector(".err").textContent =
        answers[it.id] === undefined ? "Esta pregunta es obligatoria." : `Introduce un valor entre ${it.min} y ${it.max}.`;
      firstBad = firstBad || w;
    });
    const msg = document.getElementById("submit-msg");
    if (firstBad) {
      const n = document.querySelectorAll(".item.invalid").length;
      msg.textContent = `Faltan ${n} respuesta${n > 1 ? "s" : ""} por completar o corregir.`;
      msg.className = "error-text";
      firstBad.scrollIntoView({ behavior: "smooth", block: "center" });
      const f = firstBad.querySelector("input,textarea"); if (f) f.focus({ preventScroll: true });
      return;
    }

    const payload = { action: "submit", form: form.id, answers: Object.assign({}, answers),
      duration: Math.round((Date.now() - startedAt) / 1000), pid };
    const btn = document.getElementById("submit-btn");
    btn.disabled = true; btn.textContent = "Enviando…";
    msg.className = "muted"; msg.textContent = "";

    try {
      if (demo) {
        console.log("DEMO payload", payload);
        window.__lastPayload = payload;
      } else {
        await api(payload);
      }
      try { sessionStorage.removeItem(draftKey()); } catch (e) {}
      const done = el("div", { class: "card" }, [el("h1", { text: "¡Gracias!" }), ...paragraphs(form.thankYou)]);
      if (demo) done.append(el("details", {}, [el("summary", { text: "Modo demo: datos que se habrían enviado" }),
        el("pre", { text: JSON.stringify(payload, null, 2) })]));
      root.replaceChildren(done);
      window.scrollTo(0, 0);
    } catch (err) {
      btn.disabled = false; btn.textContent = "Reintentar envío";
      msg.className = "error-text";
      msg.textContent = "No se pudieron enviar las respuestas (" + err.message + "). Comprueba tu conexión y vuelve a intentarlo; tus respuestas no se han perdido.";
    }
  }
})();
