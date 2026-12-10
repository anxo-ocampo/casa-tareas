// Curso IA — mismo acceso que Casa · Tareas.
// El contenido, el progreso y los audios viven en Supabase (solo miembros);
// en GitHub solo está esta página vacía.
import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm';
import { SUPABASE_URL, SUPABASE_ANON_KEY, PEOPLE } from './config.js';

const sb = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
const BUCKET = 'curso-audio';
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const TAG = { ok: ['t-ok', 'Fiable'], me: ['t-me', 'Mi criterio'], q: ['t-q', 'Búsqueda'] };

const st = { me: null, data: null, prog: {}, audio: {}, urls: {} };

// ---------- acceso ----------
function showLogin(msg = '') {
  $('course').hidden = true;
  $('gate').hidden = false;
  $('gate').innerHTML = `
    <form id="lf">
      <h2>Curso IA</h2>
      <p>Entra con el mismo email y contraseña que en Tareas de casa.</p>
      <input id="em" type="email" placeholder="Email" required autocomplete="email" inputmode="email">
      <input id="pw" type="password" placeholder="Contraseña" required autocomplete="current-password">
      <button type="submit">Entrar</button>
      <p class="msg" role="status">${esc(msg)}</p>
    </form>`;
  $('lf').addEventListener('submit', async (e) => {
    e.preventDefault();
    const { error } = await sb.auth.signInWithPassword({ email: $('em').value.trim().toLowerCase(), password: $('pw').value });
    if (error) showLogin(error.message === 'Invalid login credentials' ? 'Email o contraseña incorrectos.' : 'No se pudo entrar: ' + error.message);
    else boot();
  });
}

async function boot() {
  const { data: { session } } = await sb.auth.getSession();
  if (!session) return showLogin();
  const email = (session.user.email || '').toLowerCase();
  const { data: member } = await sb.from('members').select('person').eq('email', email).maybeSingle();
  if (!member) { await sb.auth.signOut(); return showLogin('Este email no está autorizado.'); }
  st.me = member.person;
  const { data: row, error } = await sb.from('curso').select('data').eq('id', 1).maybeSingle();
  if (error || !row) throw new Error(error?.message || 'No hay contenido del curso en la base de datos.');
  st.data = row.data;
  await Promise.all([loadProgress(), loadAudio()]);
  $('gate').hidden = true;
  $('course').hidden = false;
  render();
}

// ---------- datos ----------
async function loadProgress() {
  const { data } = await sb.from('curso_progreso').select('person, jornada, hecha, posicion');
  st.prog = {};
  for (const r of data || []) (st.prog[r.person] ||= {})[r.jornada] = r;
}

async function loadAudio() {
  const { data } = await sb.storage.from(BUCKET).list('', { limit: 100, sortBy: { column: 'updated_at', order: 'desc' } });
  st.audio = {};
  for (const f of data || []) {
    const m = /^jornada-(\d+)\./.exec(f.name);
    if (m && !st.audio[m[1]]) st.audio[m[1]] = f.name; // el más reciente
  }
  const names = Object.values(st.audio);
  st.urls = {};
  if (names.length) {
    const { data: signed } = await sb.storage.from(BUCKET).createSignedUrls(names, 6 * 3600);
    for (const s of signed || []) if (s.signedUrl) st.urls[s.path] = s.signedUrl;
  }
}

const mine = (n) => st.prog[st.me]?.[n] || {};
async function saveProg(n, patch) {
  const row = { person: st.me, jornada: n, hecha: !!mine(n).hecha, posicion: mine(n).posicion || 0, ...patch, updated_at: new Date().toISOString() };
  (st.prog[st.me] ||= {})[n] = row;
  await sb.from('curso_progreso').upsert(row);
}

// ---------- vista ----------
function render() {
  const J = st.data.jornadas;
  updateWho();

  $('mods').innerHTML = J.map((m) => {
    const file = st.audio[m.n], url = file && st.urls[file], done = mine(m.n).hecha;
    return `<details class="mod${done ? ' done' : ''}" id="j${m.n}">
<summary><div class="num">${m.n}</div><div class="sum"><h3>${esc(m.t)}</h3><span>${esc(m.s)}</span></div>
<label class="chk" onclick="event.stopPropagation()"><input type="checkbox" data-n="${m.n}" ${done ? 'checked' : ''}> Completada</label></summary>
<div class="body"><div>
<p>${esc(m.why)}</p>
<h4>Tu podcast de la jornada${m.dur && url ? ' · ' + esc(m.dur) : ''}</h4>
${url ? `<div class="pod"><audio controls preload="metadata" src="${esc(url)}" data-pod="${m.n}"></audio>
  <div class="spd">${[1, 1.25, 1.5, 1.75].map((v) => `<button data-spd="${v}" data-for="${m.n}" class="${v === 1 ? 'on' : ''}">${v}×</button>`).join('')}</div></div>`
  : '<p class="muted">Pendiente: genéralo en NotebookLM con el guion y súbelo aquí.</p>'}
<label class="up"><input type="file" accept="audio/*,.m4a,.mp3" data-up="${m.n}"><button type="button" data-pick="${m.n}">${url ? 'Reemplazar audio' : 'Subir audio'}</button><span data-upmsg="${m.n}"></span></label>
<h4>Escuchar y ver</h4><ul class="res">${m.res.map((r) => `<li><span class="tag ${TAG[r.tag][0]}">${TAG[r.tag][1]}</span><a href="${esc(r.u)}" target="_blank" rel="noopener">${esc(r.t)}</a><small>${esc(r.meta)}</small>${r.yt ? `<small><a href="https://www.youtube.com/watch?v=${esc(r.yt)}" target="_blank" rel="noopener">▶ Ver el vídeo en YouTube</a></small>` : ''}</li>`).join('')}</ul>
<h4>Reto práctico</h4><div class="reto"><ul>${m.reto.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></div>
${m.warn ? `<p class="warn">${esc(m.warn)}</p>` : ''}
</div><div>
<h4>Guion para tu podcast en NotebookLM</h4>
<pre class="g" id="g${m.n}">${esc(m.g)}</pre>
<button data-copy="${m.n}">Copiar guion</button>
</div></div></details>`;
  }).join('');

  $('src').innerHTML = (st.data.fuentes || []).map((s) => `<li><a href="${esc(s[1])}" target="_blank" rel="noopener">${esc(s[0])}</a></li>`).join('');
  bindAudio();
  drawMap();
}

function updateWho() {
  const J = st.data.jornadas, other = st.me === 'anxo' ? 'mar' : 'anxo';
  const c = (p) => J.filter((m) => st.prog[p]?.[m.n]?.hecha).length;
  $('who').textContent = `${PEOPLE[st.me].name}: ${c(st.me)}/${J.length} · ${PEOPLE[other].name}: ${c(other)}/${J.length}`;
}

function bindAudio() {
  document.querySelectorAll('audio[data-pod]').forEach((a) => {
    const n = Number(a.dataset.pod);
    a.addEventListener('loadedmetadata', () => {
      const t = mine(n).posicion || 0;
      if (t > 5 && t < a.duration - 5) a.currentTime = t;
    });
    let last = 0;
    const keep = () => saveProg(n, { posicion: a.currentTime });
    a.addEventListener('timeupdate', () => { if (Math.abs(a.currentTime - last) >= 15) { last = a.currentTime; keep(); } });
    a.addEventListener('pause', keep);
  });
}

function drawMap() {
  const J = st.data.jornadas;
  const pts = [[8, 78], [22, 58], [14, 32], [32, 18], [46, 38], [58, 64], [72, 46], [80, 20], [92, 52]];
  const H = 62.5, P = pts.map(([x, y]) => [x, (y * H) / 100]);
  const next = J.find((m) => !mine(m.n).hecha);
  $('map').innerHTML = `<svg viewBox="0 0 100 ${H}" preserveAspectRatio="xMidYMid meet">
  <path d="M${P.map((p) => p.join(' ')).join(' L')}" fill="none" stroke="rgba(255,255,255,.35)" stroke-width=".7" stroke-dasharray="1.4 1.2" stroke-linecap="round"/>
  ${P.slice(0, J.length).map((p, i) => {
    const m = J[i], ok = mine(m.n).hecha, cur = next && next.n === m.n;
    return `<a href="#j${m.n}"><g><circle cx="${p[0]}" cy="${p[1] + 0.8}" r="4.6" fill="rgba(0,0,0,.25)"/>
    <circle cx="${p[0]}" cy="${p[1]}" r="4.6" fill="${ok ? '#3fd19a' : cur ? '#ff7457' : '#fff'}" stroke="#fff" stroke-width="${cur ? 1 : 0.4}"/>
    <text x="${p[0]}" y="${p[1] + 1.5}" text-anchor="middle" font-family="Archivo,sans-serif" font-weight="800" font-size="4.2" fill="${ok || cur ? '#fff' : '#2350f5'}">${ok ? '✓' : m.n}</text></g></a>`;
  }).join('')}</svg>`;
  const n = J.filter((m) => mine(m.n).hecha).length;
  $('prog').textContent = n === J.length ? 'Curso completado.' : `${n} de ${J.length} jornadas completadas · siguiente: ${next.n}. ${next.t}`;
}

// ---------- eventos ----------
document.addEventListener('change', async (e) => {
  const t = e.target;
  if (t.dataset.n) {
    const n = Number(t.dataset.n);
    await saveProg(n, { hecha: t.checked });
    $('j' + n).classList.toggle('done', t.checked);
    drawMap();
    updateWho();
  }
  if (t.dataset.up) {
    const n = t.dataset.up, f = t.files[0], msg = document.querySelector(`[data-upmsg="${n}"]`);
    if (!f) return;
    if (f.size > 50 * 1024 * 1024) { msg.textContent = 'Máximo 50 MB.'; return; }
    const ext = (f.name.split('.').pop() || 'mp3').toLowerCase();
    msg.textContent = 'Subiendo…';
    const { error } = await sb.storage.from(BUCKET).upload(`jornada-${n}.${ext}`, f, { upsert: true, contentType: f.type || (ext === 'm4a' ? 'audio/mp4' : 'audio/mpeg') });
    if (error) { msg.textContent = 'Error: ' + error.message; return; }
    msg.textContent = 'Subido.';
    await loadAudio();
    render();
    $('j' + n).open = true;
  }
});

document.addEventListener('click', async (e) => {
  const b = e.target.closest('button, a');
  if (!b) return;
  if (b.dataset.pick) { document.querySelector(`input[data-up="${b.dataset.pick}"]`).click(); return; }
  if (b.dataset.spd) {
    const a = document.querySelector(`audio[data-pod="${b.dataset.for}"]`);
    if (a) a.playbackRate = Number(b.dataset.spd);
    b.parentNode.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b));
    return;
  }
  if (b.dataset.copy) {
    const n = Number(b.dataset.copy), txt = st.data.jornadas.find((m) => m.n === n).g;
    try { await navigator.clipboard.writeText(txt); b.textContent = 'Copiado ✓'; }
    catch { const r = document.createRange(); r.selectNodeContents($('g' + n)); getSelection().removeAllRanges(); getSelection().addRange(r); b.textContent = 'Seleccionado: Ctrl/Cmd+C'; }
    setTimeout(() => (b.textContent = 'Copiar guion'), 2500);
    return;
  }
  if (b.closest('#map') && b.getAttribute('href')?.startsWith('#j')) {
    e.preventDefault();
    const d = document.querySelector(b.getAttribute('href'));
    if (d) { d.open = true; d.scrollIntoView({ behavior: 'smooth', block: 'start' }); }
  }
});

function fail(err) {
  console.error(err);
  $('course').hidden = true;
  $('gate').hidden = false;
  $('gate').innerHTML = `<div><h2>No se pudo cargar el curso</h2><p>${esc(err?.message || err)}</p><p><button onclick="location.reload()">Reintentar</button> <a href="./">Volver a Tareas</a></p></div>`;
}
window.addEventListener('unhandledrejection', (e) => fail(e.reason));
boot().catch(fail);
