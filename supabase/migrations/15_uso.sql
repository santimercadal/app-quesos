-- 15: registro de uso de la app (qué pantallas se abren y qué se toca).
-- Sirve para saber cómo se usa la app, no para auditar: por eso va en su propia
-- tabla, fuera de app.auditoria, sin el candado de escrituras ni el anti doble toque.
-- Nunca guarda nombres de clientes ni montos: solo pantalla, control y operador.

create table if not exists app.uso (
  id          bigint generated always as identity primary key,
  recibido    timestamptz not null default now(),  -- hora del servidor
  momento     timestamptz not null,                -- hora en que pasó, según el dispositivo
  user_id     uuid not null,
  operador    text not null,
  dispositivo text not null check (dispositivo in ('celular', 'pc')),
  tipo        text not null check (tipo in ('pantalla', 'modal', 'toque')),
  pantalla    text not null,
  control     text
);
create index if not exists uso_momento_idx on app.uso (momento);

alter table app.uso enable row level security;
revoke all on app.uso from anon, authenticated, public;

-- Recibe un lote: {"eventos":[{"tipo","pantalla","control","momento" (ms desde 1970),"dispositivo"}]}
-- Lo que no tenga forma válida se descarta en silencio: es estadística, no plata.
create or replace function app.registrar_uso(_p jsonb, _operador text, _uid uuid) returns jsonb
language plpgsql set search_path = app, pg_catalog as $$
declare _n int;
begin
  if jsonb_typeof(_p->'eventos') is distinct from 'array' then return jsonb_build_object('ok', true, 'n', 0); end if;

  insert into app.uso (momento, user_id, operador, dispositivo, tipo, pantalla, control)
  select
    -- CASE anidado a propósito: garantiza que el ::bigint solo se evalúe si son dígitos
    case when e->>'momento' ~ '^\d{10,13}$' then
      case when to_timestamp((e->>'momento')::bigint / 1000.0) between now() - interval '30 days' and now() + interval '1 day'
        then to_timestamp((e->>'momento')::bigint / 1000.0) else now() end
    else now() end,
    _uid,
    coalesce(_operador, ''),
    e->>'dispositivo',
    e->>'tipo',
    e->>'pantalla',
    nullif(left(regexp_replace(coalesce(e->>'control', ''), '[^A-Za-z0-9_:.-]', '', 'g'), 60), '')
  from (select value as e from jsonb_array_elements(_p->'eventos') limit 200) x
  where e->>'dispositivo' in ('celular', 'pc')
    and e->>'tipo' in ('pantalla', 'modal', 'toque')
    and e->>'pantalla' ~ '^[a-z0-9_-]{1,40}$';
  get diagnostics _n = row_count;

  -- Limpieza de a poco: se borra lo de más de 180 días en ~1 de cada 50 lotes.
  if random() < 0.02 then
    delete from app.uso where recibido < now() - interval '180 days';
  end if;

  return jsonb_build_object('ok', true, 'n', _n);
end $$;

-- public.api atiende 'registrarUso' antes de pasar al despachador, así estos
-- lotes no esperan el candado de las ventas ni llenan la auditoría.
-- El resto es igual a la versión de 04_api_seguridad.sql.
create or replace function public.api(accion text, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare v_uid uuid := auth.uid(); v_nombre text;
begin
  if v_uid is null then raise exception 'No autorizado'; end if;
  select f.nombre into v_nombre from app.perfiles f where f.user_id = v_uid and f.activo;
  if not found then raise exception 'No autorizado'; end if;
  if accion = 'registrarUso' then return app.registrar_uso(coalesce(p, '{}'::jsonb), v_nombre, v_uid); end if;
  return app.ejecutar(accion, p, v_nombre, v_uid);
end $$;

revoke execute on function app.registrar_uso(jsonb, text, uuid) from public, anon, authenticated;
revoke execute on function public.api(text, jsonb) from public, anon;
grant execute on function public.api(text, jsonb) to authenticated;
