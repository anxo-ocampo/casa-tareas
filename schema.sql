-- ============================================================
--  Tareas de casa — esquema Supabase
--  Pégalo entero en Supabase → SQL Editor → New query → Run
--  ANTES: cambia los dos emails del final por los vuestros.
-- ============================================================

-- Miembros autorizados de la casa (lista blanca)
create table if not exists public.members (
  email  text primary key check (email = lower(email)),
  person text not null check (person in ('anxo', 'mar'))
);

-- Tareas
create table if not exists public.tasks (
  id         uuid primary key default gen_random_uuid(),
  title      text not null check (char_length(title) between 1 and 200),
  section    text not null check (section in ('familia', 'casas', 'cole', 'papeleo')),
  tag        text not null,
  urgent     boolean not null default false,
  due        date,
  due_time   time,
  place      text check (place is null or char_length(place) <= 200),
  in_calendar  boolean not null default false,
  duration_min integer not null default 60 check (duration_min between 5 and 1440),
  assignee   text not null default 'ambos' check (assignee in ('anxo', 'mar', 'ambos')),
  done       boolean not null default false,
  done_at    timestamptz,
  done_by    text check (done_by in ('anxo', 'mar')),
  created_at timestamptz not null default now(),
  created_by text default lower(auth.jwt() ->> 'email')
);

create index if not exists tasks_open_idx on public.tasks (done, due);

-- ¿El usuario conectado está en la lista blanca?
create or replace function public.is_member()
returns boolean
language sql stable security definer
set search_path = public
as $$
  select exists (
    select 1 from public.members
    where email = lower(auth.jwt() ->> 'email')
  );
$$;

-- Seguridad a nivel de fila: solo los miembros ven y tocan datos
alter table public.members enable row level security;
alter table public.tasks   enable row level security;

drop policy if exists "members: leer" on public.members;
create policy "members: leer" on public.members
  for select to authenticated using (public.is_member());

drop policy if exists "tasks: todo para miembros" on public.tasks;
create policy "tasks: todo para miembros" on public.tasks
  for all to authenticated
  using (public.is_member())
  with check (public.is_member());

-- Permisos para usuarios conectados (en proyectos nuevos no siempre se dan solos)
grant usage on schema public to authenticated;
grant select on public.members to authenticated;
grant select, insert, update, delete on public.tasks to authenticated;
grant execute on function public.is_member() to authenticated;

-- Token secreto del feed de Google Calendar (solo lo lee el servidor)
create table if not exists public.calendar_feed (
  token text primary key default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '')
);
alter table public.calendar_feed enable row level security;
insert into public.calendar_feed select where not exists (select 1 from public.calendar_feed);
grant usage on schema public to service_role;
grant select on public.calendar_feed, public.tasks to service_role;

-- Tiempo real: los cambios de uno aparecen al momento en el móvil del otro
do $$
begin
  alter publication supabase_realtime add table public.tasks;
exception when duplicate_object then null;
end $$;

-- ============================================================
--  CAMBIA ESTOS EMAILS (en minúsculas)
-- ============================================================
insert into public.members (email, person) values
  ('tu-email@ejemplo.com',      'anxo'),
  ('email-de-mar@ejemplo.com',  'mar')
on conflict (email) do update set person = excluded.person;

-- ============================================================
--  Resúmenes semanales (pestaña "Resumen")
--  Los escribe una tarea programada de Claude (viernes por la tarde);
--  la web solo los lee.
-- ============================================================
create table if not exists public.resumenes (
  id             uuid primary key default gen_random_uuid(),
  created_at     timestamptz not null default now(),
  periodo_inicio date,
  periodo_fin    date,
  contenido      text not null check (char_length(contenido) between 1 and 20000)
);
create index if not exists resumenes_created_idx on public.resumenes (created_at desc);
alter table public.resumenes enable row level security;
drop policy if exists "resumenes: leer" on public.resumenes;
create policy "resumenes: leer" on public.resumenes
  for select to authenticated using (public.is_member());
grant select on public.resumenes to authenticated;

-- ============================================================
--  Curso IA (página curso.html): contenido, progreso y audios
--  Todo privado: solo miembros. En GitHub solo está la página vacía.
-- ============================================================
create table if not exists public.curso (
  id int primary key default 1 check (id = 1),
  data jsonb not null,
  updated_at timestamptz not null default now()
);
alter table public.curso enable row level security;
drop policy if exists "curso: leer" on public.curso;
create policy "curso: leer" on public.curso for select to authenticated using (public.is_member());
grant select on public.curso to authenticated;

create table if not exists public.curso_progreso (
  person text not null check (person in ('anxo','mar')),
  jornada int not null check (jornada between 1 and 50),
  hecha boolean not null default false,
  posicion real not null default 0,
  updated_at timestamptz not null default now(),
  primary key (person, jornada)
);
alter table public.curso_progreso enable row level security;
drop policy if exists "curso_progreso: miembros" on public.curso_progreso;
create policy "curso_progreso: miembros" on public.curso_progreso for all to authenticated
  using (public.is_member()) with check (public.is_member());
grant select, insert, update on public.curso_progreso to authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('curso-audio', 'curso-audio', false, 52428800,
        array['audio/mpeg','audio/mp4','audio/x-m4a','audio/m4a','audio/aac','audio/wav','audio/x-wav'])
on conflict (id) do update set public = false;
drop policy if exists "curso-audio: leer" on storage.objects;
create policy "curso-audio: leer" on storage.objects for select to authenticated
  using (bucket_id = 'curso-audio' and public.is_member());
drop policy if exists "curso-audio: subir" on storage.objects;
create policy "curso-audio: subir" on storage.objects for insert to authenticated
  with check (bucket_id = 'curso-audio' and public.is_member());
drop policy if exists "curso-audio: reemplazar" on storage.objects;
create policy "curso-audio: reemplazar" on storage.objects for update to authenticated
  using (bucket_id = 'curso-audio' and public.is_member())
  with check (bucket_id = 'curso-audio' and public.is_member());
