// Feed iCalendar (.ics) con las tareas marcadas "en calendario".
// Google Calendar se suscribe a esta URL. Protegido con un token secreto en la URL.
import { createClient } from 'npm:@supabase/supabase-js@2';

const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
const NAMES: Record<string, string> = { anxo: 'Anxo', mar: 'Mar', ambos: 'Los dos' };

const esc = (s: string) => s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
const p2 = (n: number) => String(n).padStart(2, '0');
const fmtDate = (d: Date) => `${d.getUTCFullYear()}${p2(d.getUTCMonth() + 1)}${p2(d.getUTCDate())}`;
const fmtLocal = (d: Date) => `${fmtDate(d)}T${p2(d.getUTCHours())}${p2(d.getUTCMinutes())}00`;

// Pliega líneas a 75 octetos aprox. (RFC 5545)
function fold(line: string) {
  const out: string[] = [];
  let cur = '';
  for (const ch of line) {
    if (new TextEncoder().encode(cur + ch).length > 74) { out.push(cur); cur = ' ' + ch; } else cur += ch;
  }
  out.push(cur);
  return out.join('\r\n');
}

const VTIMEZONE = [
  'BEGIN:VTIMEZONE', 'TZID:Europe/Madrid',
  'BEGIN:DAYLIGHT', 'TZOFFSETFROM:+0100', 'TZOFFSETTO:+0200', 'TZNAME:CEST', 'DTSTART:19700329T020000', 'RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU', 'END:DAYLIGHT',
  'BEGIN:STANDARD', 'TZOFFSETFROM:+0200', 'TZOFFSETTO:+0100', 'TZNAME:CET', 'DTSTART:19701025T030000', 'RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU', 'END:STANDARD',
  'END:VTIMEZONE'
];

Deno.serve(async (req) => {
  const token = new URL(req.url).searchParams.get('token') || '';
  const { data: ok } = await sb.from('calendar_feed').select('token').eq('token', token).maybeSingle();
  if (!token || !ok) return new Response('Not found', { status: 404 });

  const { data: tasks, error } = await sb
    .from('tasks')
    .select('id,title,tag,due,due_time,duration_min,place,assignee,urgent,done,created_at')
    .eq('in_calendar', true)
    .not('due', 'is', null);
  if (error) return new Response('Error', { status: 500 });

  const stamp = fmtLocal(new Date()) + 'Z';
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Casa Tareas//ES', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
    'X-WR-CALNAME:Casa · Tareas', 'X-WR-TIMEZONE:Europe/Madrid', 'REFRESH-INTERVAL;VALUE=DURATION:PT1H', 'X-PUBLISHED-TTL:PT1H', ...VTIMEZONE];

  for (const t of tasks ?? []) {
    const [y, m, d] = t.due.split('-').map(Number);
    lines.push('BEGIN:VEVENT', `UID:${t.id}@casa-tareas`, `DTSTAMP:${stamp}`);
    if (t.due_time) {
      const [hh, mm] = t.due_time.split(':').map(Number);
      const start = new Date(Date.UTC(y, m - 1, d, hh, mm));
      const end = new Date(start.getTime() + (t.duration_min || 60) * 60000);
      lines.push(`DTSTART;TZID=Europe/Madrid:${fmtLocal(start)}`, `DTEND;TZID=Europe/Madrid:${fmtLocal(end)}`);
    } else {
      const start = new Date(Date.UTC(y, m - 1, d));
      const end = new Date(start.getTime() + 86400000);
      lines.push(`DTSTART;VALUE=DATE:${fmtDate(start)}`, `DTEND;VALUE=DATE:${fmtDate(end)}`);
    }
    const title = (t.done ? '✓ ' : '') + (t.urgent && !t.done ? '[Urgente] ' : '') + t.title;
    lines.push(fold('SUMMARY:' + esc(title)));
    lines.push(fold('DESCRIPTION:' + esc(`${t.tag} · Se encarga: ${NAMES[t.assignee] ?? t.assignee}`)));
    if (t.place) lines.push(fold('LOCATION:' + esc(t.place)));
    // Alarma: 30 min antes si tiene hora; 9:00 del día anterior si es de todo el día
    if (!t.done) {
      lines.push('BEGIN:VALARM', 'ACTION:DISPLAY', fold('DESCRIPTION:' + esc(t.title)),
        t.due_time ? 'TRIGGER:-PT30M' : 'TRIGGER:-PT15H', 'END:VALARM');
    }
    lines.push('END:VEVENT');
  }
  lines.push('END:VCALENDAR');

  return new Response(lines.join('\r\n') + '\r\n', {
    headers: { 'Content-Type': 'text/calendar; charset=utf-8', 'Cache-Control': 'no-cache' }
  });
});
