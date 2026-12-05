import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm';
import { SUPABASE_URL, SUPABASE_ANON_KEY, PEOPLE, SECTIONS, TAG_COLORS, DONE_VISIBLE_DAYS } from './config.js';

const sb = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
const app = document.getElementById('app');
const dlg = document.getElementById('taskDialog');

const SECTION = Object.fromEntries(SECTIONS.map((s) => [s.id, s]));
const TABS = [{ id: 'hoy', name: 'Hoy y urgentes' }, ...SECTIONS.map((s) => ({ id: s.id, name: s.name })), { id: 'todo', name: 'Todo' }];

const state = {
  session: null,
  me: null,
  tasks: [],
  tab: localStorageGet('tab') || 'hoy',
  grouped: localStorageGet('grouped') !== 'false',
  error: '',
  channel: null,
  loginMsg: '',
  loginEmail: ''
};

// ---------- utilidades ----------
function localStorageGet(k) { try { return localStorage.getItem('casa.' + k); } catch { return null; } }
function localStorageSet(k, v) { try { localStorage.setItem('casa.' + k, v); } catch { /* sin almacenamiento */ } }

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = (n) => String(n).padStart(2, '0');
const isoDay = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const today = () => isoDay(new Date());
const tomorrow = () => { const d = new Date(); d.setDate(d.getDate() + 1); return isoDay(d); };
const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

const isOverdue = (t) => !t.done && t.due && t.due < today();
const isHotish = (t) => t.urgent || (t.due && t.due <= today());
const isHot = (t) => !t.done && isHotish(t);
const doneToday = (t) => t.done && t.done_at && isoDay(new Date(t.done_at)) === today();
const tagColor = (tag) => TAG_COLORS[tag] || ['#f1f5f9', '#334155'];
const pending = (xs) => xs.filter((t) => !t.done).length;

function dueLabel(t) {
  if (!t.due) return '';
  if (t.due === today()) return 'Hoy';
  if (t.due === tomorrow()) return 'Mañana';
  const [, m, d] = t.due.split('-').map(Number);
  const txt = `${d} ${MONTHS[m - 1]}`;
  return isOverdue(t) ? `Vencida · ${txt}` : txt;
}

function longDate() {
  const s = new Intl.DateTimeFormat('es-ES', { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date());
  return s.charAt(0).toUpperCase() + s.slice(1);
}

// ---------- datos ----------
function tasksInTab(id) {
  if (id === 'hoy') return state.tasks.filter((t) => isHotish(t) && (!t.done || doneToday(t)));
  if (id === 'todo') return state.tasks;
  return state.tasks.filter((t) => t.section === id);
}

function sortTasks(xs) {
  return [...xs].sort((a, b) => {
    if (a.done !== b.done) return a.done ? 1 : -1;
    if (a.done) return (b.done_at || '').localeCompare(a.done_at || '');
    const ha = isHot(a), hb = isHot(b);
    if (ha !== hb) return ha ? -1 : 1;
    if (a.urgent !== b.urgent) return a.urgent ? -1 : 1;
    return (a.due || '9999').localeCompare(b.due || '9999') || a.created_at.localeCompare(b.created_at);
  });
}

function buildGroups(tabId, list) {
  const tab = TABS.find((t) => t.id === tabId);
  const neutral = ['#e0e7ff', '#3730a3'];
  if (!state.grouped) return [{ name: tab.name, color: neutral, items: list }];
  const sec = SECTION[tabId];
  if (sec) {
    const groups = sec.tags.map((tag) => ({ name: tag, color: tagColor(tag), items: list.filter((t) => t.tag === tag) }));
    const others = list.filter((t) => !sec.tags.includes(t.tag));
    if (others.length) groups.push({ name: 'Otras', color: neutral, items: others });
    return groups;
  }
  return SECTIONS.map((s) => ({ name: s.name, color: neutral, items: list.filter((t) => t.section === s.id) }));
}

async function loadTasks() {
  const since = new Date(Date.now() - DONE_VISIBLE_DAYS * 864e5).toISOString();
  const { data, error } = await sb
    .from('tasks')
    .select('*')
    .or(`done.eq.false,done_at.gte."${since}"`)
    .order('created_at');
  if (error) state.error = 'Error cargando tareas: ' + error.message;
  else { state.tasks = data; state.error = ''; }
  render();
}

async function toggleDone(id) {
  const t = state.tasks.find((x) => x.id === id);
  if (!t) return;
  const done = !t.done;
  const patch = { done, done_at: done ? new Date().toISOString() : null, done_by: done ? state.me : null };
  Object.assign(t, patch);
  render();
  const { error } = await sb.from('tasks').update(patch).eq('id', id);
  if (error) { state.error = 'No se pudo guardar: ' + error.message; await loadTasks(); }
}

// ---------- sesión ----------
async function start() {
  const email = (state.session.user.email || '').toLowerCase();
  const { data: member, error } = await sb.from('members').select('person').eq('email', email).maybeSingle();
  if (error || !member) {
    state.loginMsg = 'Este email no está autorizado en esta casa.';
    await sb.auth.signOut();
    return;
  }
  state.me = member.person;
  await loadTasks();
  if (!state.channel) {
    state.channel = sb
      .channel('tasks-changes')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'tasks' }, () => loadTasks())
      .subscribe();
  }
}

function stop() {
  if (state.channel) { sb.removeChannel(state.channel); state.channel = null; }
  state.me = null;
  state.tasks = [];
}

sb.auth.onAuthStateChange((_event, session) => {
  const wasIn = !!state.session;
  state.session = session;
  // Diferido: no se deben hacer llamadas a Supabase dentro de este callback
  if (session && !wasIn) setTimeout(start, 0);
  if (!session) { stop(); render(); }
});

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && state.me) loadTasks();
});

// ---------- vistas ----------
function render() {
  if (!state.session) return renderLogin();
  if (!state.me) { app.innerHTML = '<p class="loading">Cargando…</p>'; return; }

  const list = sortTasks(tasksInTab(state.tab));
  const groups = buildGroups(state.tab, list).filter((g) => g.items.length);
  const byTag = !!SECTION[state.tab];
  const showTag = !(state.grouped && byTag);
  const doneN = list.length - pending(list);
  const pct = list.length ? Math.round((doneN * 100) / list.length) : 0;
  const me = PEOPLE[state.me];
  const tabName = TABS.find((t) => t.id === state.tab).name;

  app.innerHTML = `
    <header class="top">
      <div>
        <p class="date">${esc(longDate())}</p>
        <h1>¿Qué toca hoy en casa?</h1>
      </div>
      <div class="top-right">
        <span class="avatar" title="${esc(me.name)}" style="background:${me.bg};color:${me.fg}">${esc(me.initial)}</span>
        <button class="btn primary desktop-only" data-action="new">+ Añadir tarea</button>
        <button class="btn ghost" data-action="logout">Salir</button>
      </div>
    </header>

    <nav class="tabs" aria-label="Secciones">
      ${TABS.map((t) => {
        const on = t.id === state.tab;
        return `<button class="tab ${t.id === 'hoy' ? 'hot' : ''} ${on ? 'on' : ''}" data-action="tab" data-tab="${t.id}" aria-pressed="${on}">
          ${esc(t.name)}<span class="badge">${pending(tasksInTab(t.id))}</span></button>`;
      }).join('')}
    </nav>

    <section class="bar">
      <div class="progress">
        <div class="progress-label">${esc(tabName)} · ${doneN} de ${list.length} hechas</div>
        <div class="progress-track"><div class="progress-fill" style="width:${pct}%"></div></div>
      </div>
      <button class="btn toggle ${state.grouped ? 'on' : ''}" data-action="group" aria-pressed="${state.grouped}">
        ${byTag ? 'Agrupar por etiqueta' : 'Agrupar por sección'}
      </button>
    </section>

    ${state.error ? `<p class="error" role="alert">${esc(state.error)}</p>` : ''}

    <main class="groups">
      ${groups.length ? groups.map((g) => `
        <section class="group">
          <div class="group-head">
            <span class="pill big" style="background:${g.color[0]};color:${g.color[1]}">${esc(g.name)}</span>
            <span class="muted">${pending(g.items)} pendientes</span>
          </div>
          <div class="cards">${g.items.map((t) => taskHTML(t, showTag)).join('')}</div>
        </section>`).join('') : `<p class="empty">Nada pendiente aquí.</p>`}
    </main>

    <button class="fab" data-action="new" aria-label="Nueva tarea">
      <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.5" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>
    </button>`;
}

function taskHTML(t, showTag) {
  const p = PEOPLE[t.assignee] || PEOPLE.ambos;
  const [soft, ink] = tagColor(t.tag);
  const due = dueLabel(t);
  const doneBy = t.done && t.done_by && PEOPLE[t.done_by] ? PEOPLE[t.done_by].name : '';
  return `
    <article class="task ${t.done ? 'is-done' : ''}">
      <button class="check" data-action="toggle" data-id="${t.id}" aria-pressed="${t.done}"
        aria-label="${t.done ? 'Desmarcar' : 'Marcar como hecha'}: ${esc(t.title)}">
        <span><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12l5 5L20 7"/></svg></span>
      </button>
      <div class="task-body">
        <button class="task-title" data-action="edit" data-id="${t.id}">${esc(t.title)}</button>
        <div class="meta">
          ${t.urgent && !t.done ? '<span class="pill urgent">Urgente</span>' : ''}
          ${showTag ? `<span class="pill" style="background:${soft};color:${ink}">${esc(t.tag)}</span>` : ''}
          ${due ? `<span class="due ${isOverdue(t) ? 'late' : ''}">${esc(due)}</span>` : ''}
          <span class="who" style="background:${p.bg};color:${p.fg}">${esc(p.name)}</span>
        </div>
        ${doneBy ? `<div class="done-by">Hecha por ${esc(doneBy)}</div>` : ''}
      </div>
    </article>`;
}

function renderLogin() {
  const sent = !!state.loginEmail;
  app.innerHTML = `
    <div class="login">
      <img src="icon.svg" alt="" width="64" height="64">
      <h1>Tareas de casa</h1>
      <p>${sent ? `Te hemos enviado un correo a <strong>${esc(state.loginEmail)}</strong>.` : 'Entra con tu email y te enviaremos un acceso.'}</p>
      ${sent ? `
      <form id="codeForm">
        <label for="code">Escribe el código del correo (o abre su enlace en este dispositivo)</label>
        <input id="code" required inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6,10}" maxlength="10">
        <button class="btn primary" type="submit">Entrar</button>
        <button class="btn ghost" type="button" id="otherEmail">Usar otro email</button>
      </form>` : `
      <form id="loginForm">
        <label for="email">Email</label>
        <input id="email" type="email" required autocomplete="email" inputmode="email">
        <button class="btn primary" type="submit">Enviarme el acceso</button>
      </form>`}
      <p class="msg" role="status">${esc(state.loginMsg)}</p>
    </div>`;

  if (!sent) {
    document.getElementById('loginForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const email = document.getElementById('email').value.trim().toLowerCase();
      const { error } = await sb.auth.signInWithOtp({
        email,
        options: { emailRedirectTo: location.origin + location.pathname, shouldCreateUser: false }
      });
      if (error) state.loginMsg = 'No se pudo enviar: ' + error.message;
      else { state.loginEmail = email; state.loginMsg = ''; }
      renderLogin();
    });
    return;
  }

  document.getElementById('otherEmail').addEventListener('click', () => {
    state.loginEmail = ''; state.loginMsg = ''; renderLogin();
  });
  document.getElementById('codeForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const token = document.getElementById('code').value.trim();
    const { error } = await sb.auth.verifyOtp({ email: state.loginEmail, token, type: 'email' });
    if (error) { state.loginMsg = 'Código no válido o caducado: ' + error.message; renderLogin(); }
    else { state.loginEmail = ''; state.loginMsg = ''; }
  });
}

// ---------- formulario ----------
function openForm(t) {
  const isNew = !t;
  const section = t?.section || (SECTION[state.tab] ? state.tab : 'familia');
  dlg.innerHTML = `
    <form class="form" novalidate>
      <h2>${isNew ? 'Nueva tarea' : 'Editar tarea'}</h2>
      <label>Tarea<input name="title" required maxlength="200" value="${esc(t?.title || '')}" autocomplete="off"></label>
      <div class="row">
        <label>Sección<select name="section">
          ${SECTIONS.map((s) => `<option value="${s.id}" ${s.id === section ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}
        </select></label>
        <label>Etiqueta<select name="tag"></select></label>
      </div>
      <div class="row">
        <label>Fecha<input type="date" name="due" value="${t?.due || ''}"></label>
        <label>Se encarga<select name="assignee">
          ${Object.entries(PEOPLE).map(([k, p]) => `<option value="${k}" ${(t?.assignee || 'ambos') === k ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}
        </select></label>
      </div>
      <label class="checkline"><input type="checkbox" name="urgent" ${t?.urgent ? 'checked' : ''}> Urgente</label>
      <p class="form-error" role="alert"></p>
      <div class="actions">
        ${isNew ? '' : '<button type="button" class="btn danger" data-act="delete">Borrar</button>'}
        <span class="spacer"></span>
        <button type="button" class="btn ghost" data-act="cancel">Cancelar</button>
        <button type="submit" class="btn primary">Guardar</button>
      </div>
    </form>`;

  const f = dlg.querySelector('form');
  const el = f.elements;
  const errBox = f.querySelector('.form-error');

  const fillTags = (selected) => {
    const tags = [...SECTION[el.section.value].tags];
    if (selected && !tags.includes(selected)) tags.push(selected);
    el.tag.innerHTML = tags.map((tag) => `<option ${tag === selected ? 'selected' : ''}>${esc(tag)}</option>`).join('');
  };
  fillTags(t?.tag);
  el.section.addEventListener('change', () => fillTags());

  f.addEventListener('click', async (e) => {
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (act === 'cancel') dlg.close();
    if (act === 'delete' && confirm('¿Borrar esta tarea? No se puede deshacer.')) {
      const { error } = await sb.from('tasks').delete().eq('id', t.id);
      if (error) errBox.textContent = 'No se pudo borrar: ' + error.message;
      else { dlg.close(); loadTasks(); }
    }
  });

  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    const row = {
      title: el.title.value.trim(),
      section: el.section.value,
      tag: el.tag.value,
      due: el.due.value || null,
      assignee: el.assignee.value,
      urgent: el.urgent.checked
    };
    if (!row.title) { errBox.textContent = 'Escribe la tarea.'; el.title.focus(); return; }
    const { error } = isNew
      ? await sb.from('tasks').insert(row)
      : await sb.from('tasks').update(row).eq('id', t.id);
    if (error) errBox.textContent = 'No se pudo guardar: ' + error.message;
    else { dlg.close(); loadTasks(); }
  });

  dlg.showModal();
  el.title.focus();
}

// ---------- eventos ----------
app.addEventListener('click', (e) => {
  const b = e.target.closest('[data-action]');
  if (!b) return;
  const { action, id, tab } = b.dataset;
  if (action === 'tab') { state.tab = tab; localStorageSet('tab', tab); render(); }
  else if (action === 'group') { state.grouped = !state.grouped; localStorageSet('grouped', String(state.grouped)); render(); }
  else if (action === 'toggle') toggleDone(id);
  else if (action === 'edit') openForm(state.tasks.find((t) => t.id === id));
  else if (action === 'new') openForm(null);
  else if (action === 'logout') { state.loginMsg = ''; sb.auth.signOut(); }
});

dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); });
// El primer render lo dispara onAuthStateChange (evento INITIAL_SESSION).
