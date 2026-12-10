import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm';
import { SUPABASE_URL, SUPABASE_ANON_KEY, PEOPLE, SECTIONS, TAG_COLORS, DONE_VISIBLE_DAYS } from './config.js';

const sb = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
const app = document.getElementById('app');
const dlg = document.getElementById('taskDialog');

const SECTION = Object.fromEntries(SECTIONS.map((s) => [s.id, s]));
const TABS = [{ id: 'resumen', name: 'Resumen' }, { id: 'hoy', name: 'Hoy y urgentes' }, ...SECTIONS.map((s) => ({ id: s.id, name: s.name })), { id: 'todo', name: 'Todo' }];

const state = {
  session: null,
  me: null,
  tasks: [],
  resumen: null,
  tab: localStorageGet('tab') || 'hoy',
  tag: '',
  openDone: new Set(),
  theme: localStorageGet('theme') || 'sobrio',
  grouped: localStorageGet('grouped') !== 'false',
  error: '',
  channel: null,
  loginMsg: ''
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
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

function dueLabel(t) {
  if (!t.due) return '';
  if (t.due === today()) return 'Hoy';
  if (t.due === tomorrow()) return 'Mañana';
  const [, m, d] = t.due.split('-').map(Number);
  const txt = `${d} ${MONTHS[m - 1]}`;
  return isOverdue(t) ? `Vencida · ${txt}` : txt;
}

function fmtDuration(min) {
  const h = Math.floor(min / 60), m = min % 60;
  if (!h) return `${m} min`;
  return m ? `${h} h ${m}` : `${h} h`;
}

function timeLabel(t) {
  if (!t.due_time) return '';
  const [hh, mm] = t.due_time.split(':').map(Number);
  const dur = t.duration_min || 60;
  const endMin = hh * 60 + mm + dur;
  const end = `${pad(Math.floor(endMin / 60) % 24)}:${pad(endMin % 60)}`;
  return `${pad(hh)}:${pad(mm)}–${end} (${fmtDuration(dur)})`;
}

function longDate() {
  const s = new Intl.DateTimeFormat('es-ES', { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date());
  return s.charAt(0).toUpperCase() + s.slice(1);
}

// ---------- datos ----------
function tasksInTab(id) {
  if (id === 'hoy') return state.tasks.filter((t) => isHotish(t) && (!t.done || doneToday(t)));
  if (id === 'todo') return state.tasks;
  if (id === 'resumen') return [];
  return state.tasks.filter((t) => t.section === id);
}

// Orden: vencidas (la más antigua arriba) → hoy (por hora) → con fecha (la más cercana arriba)
// → sin fecha (urgentes primero, luego la más antigua). Las hechas, al final.
function rankOf(t) {
  if (!t.due) return 3;
  const d = today();
  return t.due < d ? 0 : t.due === d ? 1 : 2;
}

function sortTasks(xs) {
  return [...xs].sort((a, b) => {
    if (a.done !== b.done) return a.done ? 1 : -1;
    if (a.done) return (b.done_at || '').localeCompare(a.done_at || '');
    const ra = rankOf(a), rb = rankOf(b);
    if (ra !== rb) return ra - rb;
    const urg = (a.urgent === b.urgent) ? 0 : (a.urgent ? -1 : 1);
    if (ra === 3) return urg || a.created_at.localeCompare(b.created_at);
    return a.due.localeCompare(b.due) || urg || (a.due_time || '99').localeCompare(b.due_time || '99') || a.created_at.localeCompare(b.created_at);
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

async function loadResumen() {
  const { data, error } = await sb
    .from('resumenes')
    .select('created_at, periodo_inicio, periodo_fin, contenido')
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  state.resumen = error ? null : data;
  if (state.tab === 'resumen') render();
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
  loadResumen();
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
  if (document.visibilityState === 'visible' && state.me) { loadTasks(); loadResumen(); }
});

// ---------- vistas ----------
function applyTheme() {
  document.body.classList.toggle('theme-sobrio', state.theme === 'sobrio');
  document.body.classList.toggle('theme-color', state.theme !== 'sobrio');
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', state.theme === 'sobrio' ? '#111827' : '#4f46e5');
}

function subTags(tabId) {
  const sec = SECTION[tabId];
  if (!sec) return [];
  const extra = [...new Set(state.tasks.filter((t) => t.section === tabId && !sec.tags.includes(t.tag)).map((t) => t.tag))];
  return [...sec.tags, ...extra];
}

function sidebarHTML() {
  return `
    <aside class="sidebar" aria-label="Secciones">
      <div class="brand">
        <img src="icon.svg" alt="" width="32" height="32">
        <div><div class="brand-name">Casa</div><div class="brand-sub">Compartido · Anxo y Mar</div></div>
      </div>
      <nav class="side-nav">
        ${TABS.map((t) => {
          const on = t.id === state.tab;
          const tags = on ? subTags(t.id) : [];
          return `
            <button class="side-item ${t.id === 'hoy' ? 'hot' : ''} ${on && !state.tag ? 'on' : ''}" data-action="tab" data-tab="${t.id}" aria-pressed="${on && !state.tag}" aria-expanded="${on}">
              <span class="side-label">${esc(t.name)}</span>${t.id === 'resumen' ? '' : `<span class="side-count">${pending(tasksInTab(t.id))}</span>`}
            </button>
            ${tags.length ? `<div class="side-sub">${tags.map((tag) => {
              const tOn = state.tag === tag;
              return `<button class="side-subitem ${tOn ? 'on' : ''}" data-action="tag" data-tag="${esc(tag)}" aria-pressed="${tOn}">
                <span class="dot" style="background:${tagColor(tag)[1]}"></span><span class="side-label">${esc(tag)}</span><span class="side-count">${pending(tasksInTab(t.id).filter((x) => x.tag === tag))}</span>
              </button>`;
            }).join('')}</div>` : ''}`;
        }).join('')}
        <a class="side-item" href="curso.html"><span class="side-label">Curso IA</span></a>
      </nav>
    </aside>`;
}

function tabsHTML() {
  const tags = subTags(state.tab);
  return `
    <div class="tabs-wrap">
      <nav class="tabs" aria-label="Secciones">
        ${TABS.map((t) => {
          const on = t.id === state.tab;
          return `<button class="tab ${t.id === 'hoy' ? 'hot' : ''} ${on ? 'on' : ''}" data-action="tab" data-tab="${t.id}" aria-pressed="${on}">
            ${esc(t.name)}${t.id === 'resumen' ? '' : `<span class="badge">${pending(tasksInTab(t.id))}</span>`}</button>`;
        }).join('')}
        <a class="tab" href="curso.html">Curso IA</a>
      </nav>
      ${tags.length ? `<nav class="subtabs" aria-label="Filtrar por etiqueta">
        <button class="chip ${!state.tag ? 'on' : ''}" data-action="tag" data-tag="" aria-pressed="${!state.tag}">Todas</button>
        ${tags.map((tag) => {
          const on = state.tag === tag;
          const [soft, ink] = tagColor(tag);
          return `<button class="chip ${on ? 'on' : ''}" data-action="tag" data-tag="${esc(tag)}" aria-pressed="${on}" style="--soft:${soft};--ink:${ink}">${esc(tag)}<span class="chip-count">${pending(tasksInTab(state.tab).filter((x) => x.tag === tag))}</span></button>`;
        }).join('')}
      </nav>` : ''}
    </div>`;
}

function groupBody(g, showTag) {
  const open = g.items.filter((t) => !t.done);
  const done = g.items.filter((t) => t.done);
  const key = `${state.tab}|${state.tag}|${g.name}`;
  return `
    ${open.length ? `<div class="cards">${open.map((t) => taskHTML(t, showTag)).join('')}</div>` : '<p class="group-empty">Todo hecho.</p>'}
    ${done.length ? `
      <details class="done-box" data-key="${esc(key)}" ${state.openDone.has(key) ? 'open' : ''}>
        <summary>Hechas <span class="done-count">${done.length}</span></summary>
        <div class="cards">${done.map((t) => taskHTML(t, showTag)).join('')}</div>
        <div class="done-actions">
          <button class="btn danger small" data-action="clear-done" data-ids="${done.map((t) => t.id).join(',')}">Eliminar hechas (${done.length})</button>
        </div>
      </details>` : ''}`;
}

async function clearDone(ids) {
  if (!ids.length) return;
  const msg = ids.length === 1 ? '¿Eliminar la tarea hecha? No se puede deshacer.' : `¿Eliminar las ${ids.length} tareas hechas? No se puede deshacer.`;
  if (!confirm(msg)) return;
  state.tasks = state.tasks.filter((t) => !ids.includes(t.id));
  render();
  const { error } = await sb.from('tasks').delete().in('id', ids).eq('done', true);
  if (error) state.error = 'No se pudieron eliminar: ' + error.message;
  await loadTasks();
}

// ---------- resumen (dashboard) ----------
const addDays = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return isoDay(d); };

function dayHeading(iso) {
  if (iso === today()) return 'Hoy';
  if (iso === tomorrow()) return 'Mañana';
  const [y, m, d] = iso.split('-').map(Number);
  const s = new Intl.DateTimeFormat('es-ES', { weekday: 'long', day: 'numeric', month: 'short' }).format(new Date(y, m - 1, d));
  return s.charAt(0).toUpperCase() + s.slice(1);
}

// Texto simple: "## Título", "- punto" y párrafos. Todo escapado.
function noteHTML(txt) {
  let out = '', inList = false;
  for (const raw of String(txt || '').split('\n')) {
    const line = raw.trim();
    const li = /^[-*•]\s+/.test(line);
    if (inList && !li) { out += '</ul>'; inList = false; }
    if (!line) continue;
    if (li) { if (!inList) { out += '<ul>'; inList = true; } out += `<li>${esc(line.replace(/^[-*•]\s+/, ''))}</li>`; }
    else if (line.startsWith('#')) out += `<h3>${esc(line.replace(/^#+\s*/, ''))}</h3>`;
    else out += `<p>${esc(line)}</p>`;
  }
  return out + (inList ? '</ul>' : '');
}

function dashboardHTML() {
  const d = today(), in7 = addDays(7);
  const open = state.tasks.filter((t) => !t.done);
  const overdue = sortTasks(open.filter(isOverdue));
  const week = sortTasks(open.filter((t) => t.due && t.due >= d && t.due <= in7));
  const oldCut = new Date(Date.now() - 30 * 864e5).toISOString();
  const stale = sortTasks(open.filter((t) => !t.due && t.created_at < oldCut));
  const load = ['anxo', 'mar', 'ambos'].map((p) => ({ p, n: [...overdue, ...week].filter((t) => t.assignee === p).length }));
  const maxLoad = Math.max(1, ...load.map((x) => x.n));
  const days = [...new Set(week.map((t) => t.due))];
  const r = state.resumen;
  const fecha = r ? new Intl.DateTimeFormat('es-ES', { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }).format(new Date(r.created_at)) : '';

  return `
    ${state.error ? `<p class="error" role="alert">${esc(state.error)}</p>` : ''}
    <main class="dash">
      <section class="dash-card dash-note">
        <div class="dash-head"><h2>Nota de Claude</h2>${r ? `<span class="muted">${esc(fecha)}</span>` : ''}</div>
        ${r ? `<div class="note">${noteHTML(r.contenido)}</div>` : '<p class="muted">El primer resumen llegará el viernes por la tarde.</p>'}
      </section>

      <section class="dash-card dash-week">
        <div class="dash-head"><h2>Próximos 7 días</h2><span class="muted">${plural(week.length, 'tarea', 'tareas')}</span></div>
        ${days.length ? days.map((day) => `
          <h3 class="dash-day">${esc(dayHeading(day))}</h3>
          <div class="cards">${week.filter((t) => t.due === day).map((t) => taskHTML(t, true)).join('')}</div>`).join('')
        : '<p class="muted">Nada con fecha esta semana.</p>'}
      </section>

      <section class="dash-card">
        <div class="dash-head"><h2>Vencidas</h2><span class="muted">${overdue.length}</span></div>
        ${overdue.length ? `<div class="cards">${overdue.map((t) => taskHTML(t, true)).join('')}</div>` : '<p class="muted">Ninguna. Bien.</p>'}
      </section>

      <section class="dash-card">
        <div class="dash-head"><h2>Carga por persona</h2><span class="muted">vencidas + 7 días</span></div>
        ${load.map(({ p, n }) => `
          <div class="load-row">
            <span class="who" style="background:${PEOPLE[p].bg};color:${PEOPLE[p].fg}">${esc(PEOPLE[p].name)}</span>
            <div class="load-track"><div class="load-fill" style="width:${Math.round((n * 100) / maxLoad)}%;background:${PEOPLE[p].fg}"></div></div>
            <strong>${n}</strong>
          </div>`).join('')}
      </section>

      <section class="dash-card">
        <div class="dash-head"><h2>Sin fecha desde hace más de 30 días</h2><span class="muted">${stale.length}</span></div>
        ${stale.length ? `<div class="cards">${stale.map((t) => taskHTML(t, true)).join('')}</div>` : '<p class="muted">Nada olvidado.</p>'}
      </section>
    </main>`;
}

function render() {
  applyTheme();
  if (!state.session) return renderLogin();
  if (!state.me) { app.innerHTML = '<p class="loading">Cargando…</p>'; return; }

  let list = sortTasks(tasksInTab(state.tab));
  if (state.tag) list = list.filter((t) => t.tag === state.tag);
  const byTag = !!SECTION[state.tab];
  const groups = state.tag
    ? [{ name: state.tag, color: tagColor(state.tag), items: list }]
    : buildGroups(state.tab, list).filter((g) => g.items.length);
  const showTag = !state.tag && !(state.grouped && byTag);
  const doneN = list.length - pending(list);
  const pct = list.length ? Math.round((doneN * 100) / list.length) : 0;
  const me = PEOPLE[state.me];
  const tabName = TABS.find((t) => t.id === state.tab).name;
  const title = state.tag ? `${tabName} · ${state.tag}` : tabName;
  const hot = pending(tasksInTab('hoy'));
  const sobrio = state.theme === 'sobrio';
  const isDash = state.tab === 'resumen';

  app.innerHTML = `
    <div class="layout">
      ${sidebarHTML()}
      <div class="content">
        <header class="top">
          <div>
            <p class="date">${esc(longDate())}</p>
            <h1>${sobrio ? esc(title) : '¿Qué toca hoy en casa?'}</h1>
            ${sobrio ? `<p class="stats"><strong class="stat-hot">${hot} hoy y urgentes</strong> · ${pending(list)} pendientes · ${doneN} hechas</p>` : ''}
          </div>
          <div class="top-right">
            <button class="btn ghost theme-btn" data-action="theme">${sobrio ? 'Aspecto colorido' : 'Aspecto sobrio'}</button>
            <span class="avatar" title="${esc(me.name)}" style="background:${me.bg};color:${me.fg}">${esc(me.initial)}</span>
            <button class="btn primary desktop-only" data-action="new">+ Nueva tarea</button>
            <button class="btn ghost" data-action="logout">Salir</button>
          </div>
        </header>

        ${tabsHTML()}

        ${isDash ? dashboardHTML() : `<section class="bar">
          <div class="progress">
            <div class="progress-label">${esc(title)} · ${doneN} de ${list.length} hechas</div>
            <div class="progress-track"><div class="progress-fill" style="width:${pct}%"></div></div>
          </div>
          ${state.tag ? '' : `<button class="btn toggle ${state.grouped ? 'on' : ''}" data-action="group" aria-pressed="${state.grouped}">
            ${byTag ? 'Agrupar por etiqueta' : 'Agrupar por sección'}</button>`}
        </section>

        ${state.error ? `<p class="error" role="alert">${esc(state.error)}</p>` : ''}

        <main class="groups">
          ${groups.length ? groups.map((g) => `
            <section class="group">
              <div class="group-head">
                <span class="pill big" style="background:${g.color[0]};color:${g.color[1]}"><span class="dot" style="background:${g.color[1]}"></span>${esc(g.name)}</span>
                <span class="muted">${plural(pending(g.items), 'pendiente', 'pendientes')}</span>
              </div>
              ${groupBody(g, showTag)}
            </section>`).join('') : `<p class="empty">Nada pendiente aquí.</p>`}
        </main>`}
      </div>
    </div>

    <button class="fab" data-action="new" aria-label="Nueva tarea">
      <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.5" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>
    </button>`;
}

const CAL_ICON = '<span class="cal" title="En Google Calendar" aria-label="En Google Calendar"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 10h18"/></svg></span>';

function taskHTML(t, showTag) {
  const p = PEOPLE[t.assignee] || PEOPLE.ambos;
  const [soft, ink] = tagColor(t.tag);
  const due = [dueLabel(t), timeLabel(t)].filter(Boolean).join(' · ');
  const mapUrl = t.place ? 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(t.place) : '';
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
          ${due ? `<span class="due ${isOverdue(t) ? 'late' : ''}">${t.in_calendar ? CAL_ICON : ''}${esc(due)}</span>` : ''}
          <span class="who" style="background:${p.bg};color:${p.fg}">${esc(p.name)}</span>
        </div>
        ${t.place ? `<a class="place" href="${mapUrl}" target="_blank" rel="noopener"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 21s-7-6.1-7-11a7 7 0 0 1 14 0c0 4.9-7 11-7 11z"/><circle cx="12" cy="10" r="2.5"/></svg>${esc(t.place)}</a>` : ''}
        ${doneBy ? `<div class="done-by">Hecha por ${esc(doneBy)}</div>` : ''}
      </div>
    </article>`;
}

function renderLogin() {
  applyTheme();
  app.innerHTML = `
    <div class="login">
      <img src="icon.svg" alt="" width="64" height="64">
      <h1>Tareas de casa</h1>
      <p>Solo tendrás que entrar una vez en cada dispositivo.</p>
      <form id="loginForm">
        <label for="email">Email</label>
        <input id="email" type="email" required autocomplete="email" inputmode="email">
        <label for="password">Contraseña</label>
        <input id="password" type="password" required autocomplete="current-password">
        <button class="btn primary" type="submit">Entrar</button>
      </form>
      <p class="msg" role="status">${esc(state.loginMsg)}</p>
    </div>`;
  document.getElementById('loginForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const email = document.getElementById('email').value.trim().toLowerCase();
    const password = document.getElementById('password').value;
    const { error } = await sb.auth.signInWithPassword({ email, password });
    if (error) {
      state.loginMsg = error.message === 'Invalid login credentials'
        ? 'Email o contraseña incorrectos.'
        : 'No se pudo entrar: ' + error.message;
      renderLogin();
    } else {
      state.loginMsg = '';
    }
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
        <label>Hora<input type="time" name="due_time" value="${t?.due_time ? t.due_time.slice(0, 5) : ''}"></label>
      </div>
      <label>Lugar<input name="place" maxlength="200" value="${esc(t?.place || '')}" autocomplete="off" placeholder="Opcional"></label>
      <div class="row">
        <label>Se encarga<select name="assignee">
          ${Object.entries(PEOPLE).map(([k, p]) => `<option value="${k}" ${(t?.assignee || 'ambos') === k ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}
        </select></label>
      </div>
      <label class="checkline"><input type="checkbox" name="urgent" ${t?.urgent ? 'checked' : ''}> Urgente</label>
      <div class="row cal-row">
        <label class="checkline"><input type="checkbox" name="in_calendar" ${t?.in_calendar ? 'checked' : ''}> Publicar en Google Calendar</label>
        <label>Duración<select name="duration_min">
          ${[[15, '15 min'], [30, '30 min'], [60, '1 h'], [90, '1 h 30'], [120, '2 h'], [180, '3 h'], [240, '4 h'], [480, '8 h']]
            .map(([v, l]) => `<option value="${v}" ${(t?.duration_min || 60) === v ? 'selected' : ''}>${l}</option>`).join('')}
        </select></label>
      </div>
      <p class="hint">Sin hora se publica como evento de todo el día. Necesita fecha.</p>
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
  fillTags(t?.tag || (state.tag && el.section.value === state.tab ? state.tag : undefined));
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
      due_time: el.due_time.value || null,
      place: el.place.value.trim() || null,
      in_calendar: el.in_calendar.checked,
      duration_min: Number(el.duration_min.value),
      assignee: el.assignee.value,
      urgent: el.urgent.checked
    };
    if (!row.title) { errBox.textContent = 'Escribe la tarea.'; el.title.focus(); return; }
    if (row.in_calendar && !row.due) { errBox.textContent = 'Para publicarla en el calendario, ponle una fecha.'; el.due.focus(); return; }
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
  if (action === 'tab') { state.tab = tab; state.tag = ''; localStorageSet('tab', tab); render(); }
  else if (action === 'clear-done') clearDone((b.dataset.ids || '').split(',').filter(Boolean));
  else if (action === 'tag') { state.tag = b.dataset.tag || ''; render(); }
  else if (action === 'theme') { state.theme = state.theme === 'sobrio' ? 'color' : 'sobrio'; localStorageSet('theme', state.theme); render(); }
  else if (action === 'group') { state.grouped = !state.grouped; localStorageSet('grouped', String(state.grouped)); render(); }
  else if (action === 'toggle') toggleDone(id);
  else if (action === 'edit') openForm(state.tasks.find((t) => t.id === id));
  else if (action === 'new') openForm(null);
  else if (action === 'logout') { state.loginMsg = ''; sb.auth.signOut(); }
});

dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); });
app.addEventListener('toggle', (e) => {
  const box = e.target;
  if (!box.matches?.('details.done-box')) return;
  if (box.open) state.openDone.add(box.dataset.key); else state.openDone.delete(box.dataset.key);
}, true);
// El primer render lo dispara onAuthStateChange (evento INITIAL_SESSION).
