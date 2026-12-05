# Casa · Tareas

To-Do familiar compartido. Web estática (HTML + JS, sin compilación) en **GitHub Pages** y datos en **Supabase** (gratis): inicio de sesión por email, sincronización en tiempo real entre los dos y seguridad por lista blanca.

## Archivos

| Archivo | Qué es |
|---|---|
| `config.js` | **Lo único que editas**: claves de Supabase, personas, secciones, etiquetas y colores |
| `schema.sql` | Base de datos: tablas, seguridad y tiempo real. Se ejecuta una vez en Supabase |
| `index.html`, `app.js`, `styles.css` | La aplicación |
| `manifest.webmanifest`, `icon.svg` | Para instalarla en el móvil como si fuera una app |

---

## 1. Supabase (unos 10 minutos)

1. Entra en <https://supabase.com>, crea una cuenta y luego **New project**. Elige una región de la UE y guarda la contraseña de la base de datos.
2. **SQL Editor → New query**. Pega `schema.sql`, **cambia los dos emails del final** por los vuestros (en minúsculas) y pulsa **Run**.
3. **Authentication → Sign In / Providers**:
   - Email: activado.
   - **Desactiva "Allow new users to sign up"**. Así solo entra quien tú invites.
4. **Authentication → URL Configuration** (se rellena después del paso 2 de GitHub, cuando ya tengas la URL):
   - Site URL: `https://TU-USUARIO.github.io/casa-tareas/`
   - Redirect URLs: esa misma URL y `http://localhost:8000/`
5. **Authentication → Users → Add user → Send invitation**: invita tu email y el de Mar.
6. *(Recomendado)* **Authentication → Emails → Magic Link**: añade al texto la línea `Código: {{ .Token }}`. Así podéis entrar escribiendo el código, cosa útil en el móvil cuando la app está instalada en la pantalla de inicio.
7. **Project Settings → API**: copia la **Project URL** y la clave **anon public** (o **publishable**) en `config.js`.

> Esas dos claves son públicas por diseño. Lo que protege los datos es la política de `schema.sql`: solo los emails de la tabla `members` pueden leer o escribir.

## 2. GitHub Pages (unos 5 minutos)

1. En GitHub: **New repository**, con el nombre `casa-tareas` y visibilidad **Public**. GitHub Pages es gratis en repositorios públicos; el código queda visible, pero los datos no, porque viven en Supabase.
2. **Add file → Upload files**: arrastra todos los archivos de esta carpeta y pulsa **Commit changes**.
3. **Settings → Pages → Build and deployment**:
   - Source: **Deploy from a branch**
   - Branch: `main` / `(root)` → **Save**
4. En uno o dos minutos la web estará en `https://TU-USUARIO.github.io/casa-tareas/`. Vuelve al paso 4 de Supabase y pon esa URL.

## 3. En el móvil

Abre la URL. En iPhone: Safari → Compartir → **Añadir a pantalla de inicio**. En Android: Chrome → ⋮ → **Instalar aplicación**.

---

## Uso

- **Hoy y urgentes**: tareas marcadas como urgentes o con fecha de hoy o anterior.
- **Familia / Casas / Cole / Papeleo**: cada sección agrupa por etiqueta (persona o casa). El botón de agrupar alterna entre grupos y lista plana.
- Toca el círculo para marcar una tarea como hecha. Queda registrado quién la hizo y se oculta a los 7 días.
- Toca el título de una tarea para editarla o borrarla.

## Personalizar

- **Nueva etiqueta** (por ejemplo, otra casa): añádela en `SECTIONS` y en `TAG_COLORS` dentro de `config.js`. No hace falta tocar la base de datos.
- **Nueva sección**: añádela en `SECTIONS` y en el `check (section in (...))` de `schema.sql`. Para la base de datos ya creada, ejecuta:
  ```sql
  alter table public.tasks drop constraint tasks_section_check;
  alter table public.tasks add constraint tasks_section_check
    check (section in ('familia','casas','cole','papeleo','NUEVA'));
  ```

## Probar en local

```bash
cd casa-tareas
python3 -m http.server 8000
# abre http://localhost:8000
```

## A tener en cuenta

- En el plan gratuito, Supabase **pausa el proyecto si pasa una semana sin actividad**. Si lo usáis a diario no ocurre. Si ocurre, se reactiva desde el panel.
- Coste: 0 €.
