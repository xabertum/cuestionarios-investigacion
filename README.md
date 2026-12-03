# Cuestionarios de investigación — GitHub Pages + Google Sheets

Web estática para presentar cuestionarios a participantes y un panel de administración (usuario/contraseña) para descargar las respuestas en CSV.

```
GitHub Pages (formulario + admin)  ──POST──▶  Google Apps Script  ──▶  Google Sheet (una pestaña por formulario)
```

GitHub Pages solo sirve archivos estáticos y no puede guardar datos. Por eso las respuestas van a una Google Sheet de tu cuenta, a través de un pequeño script. La contraseña de administración se comprueba en el servidor (en Apps Script), nunca en el navegador.

## Estructura

| Archivo | Qué es |
|---|---|
| `index.html` | Lista de cuestionarios activos (`forms/forms.json`) |
| `form.html?f=<id>` | El cuestionario. Opcional: `&p=CODIGO` para registrar un código de participante |
| `admin.html` | Panel de administración: login, nº de respuestas y descarga en CSV |
| `forms/*.json` | Definición de cada cuestionario |
| `assets/config.js` | **URL del backend** (la única cosa que tienes que editar) |
| `apps-script/Code.gs` | Backend: copiar en Apps Script |

---

## Instalación (una sola vez, ~15 min)

### 1. Backend en Google Sheets

1. Crea una Google Sheet nueva (p. ej. «Respuestas cuestionarios»).
2. **Extensiones → Apps Script**. Borra el contenido de `Código.gs` y pega todo `apps-script/Code.gs`. Guarda.
3. **Implementar → Nueva implementación** → tipo **Aplicación web**:
   - *Ejecutar como*: **Yo**
   - *Quién tiene acceso*: **Cualquier usuario**
   - Pulsa *Implementar*, autoriza los permisos y **copia la URL** que termina en `/exec`.
4. Vuelve a la Sheet y recarga la página. Aparecerá el menú **Cuestionarios → Configurar administrador**: elige usuario y contraseña (mín. 10 caracteres). La contraseña se guarda como hash con sal en las propiedades del script y nunca aparece en el código.

> «Cualquier usuario» significa que cualquiera puede *enviar* respuestas (igual que un Google Form). Para leer o descargar datos hace falta el token que se obtiene con usuario y contraseña.

### 2. Web en GitHub Pages

1. Edita `assets/config.js` y pega la URL `/exec` en `API_URL`.
2. Crea un repositorio en GitHub y sube todos los archivos (la raíz debe contener `index.html`).
3. **Settings → Pages → Build and deployment → Deploy from a branch → `main` / `(root)`**.
4. A los 1–2 minutos estará en `https://<tu-usuario>.github.io/<repo>/`.

Enlace para participantes:
`https://<tu-usuario>.github.io/<repo>/form.html?f=musica_personalidad`

Panel: `https://<tu-usuario>.github.io/<repo>/admin.html`

> Si el repositorio es público, el código y los JSON de los cuestionarios son visibles, pero **las respuestas no**: viven en tu Google Sheet.

---

## Añadir otro cuestionario

1. Copia `forms/musica_personalidad.json` como `forms/<nuevo_id>.json` (id: minúsculas, números, `_` o `-`).
2. Añádelo a `forms/forms.json`.
3. Súbelo a GitHub. La pestaña en la Sheet se crea sola con la primera respuesta, y aparecerá en el panel.

No hace falta tocar el backend ni volver a implementarlo.

### Tipos de pregunta

```jsonc
{ "id": "edad", "type": "number", "label": "Edad", "min": 18, "max": 99, "step": 1, "suffix": "años" }
{ "id": "sexo", "type": "choice", "label": "Sexo", "options": ["Hombre", "Mujer"] }
{ "id": "comentario", "type": "textarea", "label": "Comentarios", "required": false }
{ "id": "nombre_corto", "type": "text", "label": "…" }
```

En una sección con `"scale": { "min": 1, "max": 5, "labels": {...} }`, los ítems sin `type` son de escala tipo Likert. `"stem"` añade un encabezado común («Yo soy alguien…»). Todas las preguntas son obligatorias salvo `"required": false`.

**No cambies los `id` de un formulario que ya tiene respuestas**: son los nombres de columna del CSV. Si cambias un id, aparecerá como columna nueva.

---

## Datos y CSV

Cada fila contiene `_id`, `_fecha` (ISO, UTC), `_duracion_seg` (desde que acepta el consentimiento), `_participante` (si se usó `&p=`) y una columna por pregunta con su `id`. Las escalas se guardan como números y las opciones como texto.

En el panel puedes elegir el separador: `;` para abrirlo directamente en Excel en español, `,` para R, Python o SPSS. El archivo lleva BOM UTF-8 para que las tildes salgan bien en Excel.

Si el participante pulsa **No** en el consentimiento, no se envía ni se guarda nada.

## Seguridad

- Contraseña con hash SHA-256 y sal en *Script Properties*, y comparación en tiempo constante.
- Sesión de 4 horas con token firmado con HMAC. **Cuestionarios → Cerrar todas las sesiones** invalida todos los tokens.
- Tras 10 intentos fallidos, el login se bloquea 15 minutos.
- Se validan los nombres de formulario y de campo, el número de campos y la longitud de los valores, y se neutralizan las fórmulas (`=`, `+`, `-`, `@`) tanto en la Sheet como en el CSV.
- **Cuestionarios → Limitar formularios permitidos** restringe qué ids aceptan respuestas, para que nadie pueda crear pestañas arbitrarias.

## Actualizar el backend

Si modificas `Code.gs`: **Implementar → Gestionar implementaciones → ✏️ → Versión: Nueva versión → Implementar**. Así se mantiene la misma URL.

## Probar sin backend

Con `API_URL` vacío, el formulario funciona en **modo demo**: al enviar, muestra el JSON que se habría guardado. En local: `python3 -m http.server` y abre `http://localhost:8000/form.html?f=musica_personalidad`.
