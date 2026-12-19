-- 16: emoji de cada operador. Lo elige cada uno desde "Tu sesión" y se ve en el
-- menú lateral y al lado de su nombre en las ventas y el historial.
-- Solo se aceptan los emojis de la lista (la misma que muestra js/core.js,
-- EMOJIS_OPERADOR): así no entra cualquier texto por este campo.

alter table app.perfiles add column if not exists emoji text;

create or replace function app.emojis_permitidos() returns text[]
language sql immutable set search_path = app, pg_catalog as $$
  select array['🧀','🐄','🐐','🐑','🥛','🍕','🥖','🍷','🍇','🍯','🥐','😎','🤠','🤓','🦊','🐻',
               '🐼','🦁','🐯','🐸','🐶','🐱','🐧','🦉','⭐','🔥','⚽','🎸','🚀','🌵','🍀','👑']
$$;

-- public.api atiende tres acciones antes del despachador (como 'registrarUso' en la 15):
--   getSesion    -> nombre, rol y emoji del usuario que entró
--   getEmojis    -> {"Nombre": "emoji"} de los operadores que eligieron uno
--   guardarEmoji -> cambia el emoji propio ({"emoji": ""} lo saca)
-- Ninguna toca datos del negocio, por eso no pasan por la auditoría ni el candado.
-- El resto es igual a la versión de 15_uso.sql.
create or replace function public.api(accion text, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare v_uid uuid := auth.uid(); v_nombre text; v_rol text; v_emoji text;
begin
  if v_uid is null then raise exception 'No autorizado'; end if;
  select f.nombre, f.rol, f.emoji into v_nombre, v_rol, v_emoji from app.perfiles f where f.user_id = v_uid and f.activo;
  if not found then raise exception 'No autorizado'; end if;
  p := coalesce(p, '{}'::jsonb);

  if accion = 'registrarUso' then return app.registrar_uso(p, v_nombre, v_uid); end if;

  if accion = 'getSesion' then
    return jsonb_build_object('nombre', v_nombre, 'rol', v_rol, 'emoji', coalesce(v_emoji, ''));
  end if;

  if accion = 'getEmojis' then
    return (select coalesce(jsonb_object_agg(f.nombre, f.emoji), '{}'::jsonb)
            from app.perfiles f where f.emoji is not null);
  end if;

  if accion = 'guardarEmoji' then
    v_emoji := nullif(p->>'emoji', '');
    if v_emoji is not null and not (v_emoji = any (app.emojis_permitidos())) then
      raise exception 'Ese emoji no está en la lista';
    end if;
    update app.perfiles set emoji = v_emoji where user_id = v_uid;
    return jsonb_build_object('ok', true, 'emoji', coalesce(v_emoji, ''));
  end if;

  return app.ejecutar(accion, p, v_nombre, v_uid);
end $$;

revoke execute on function app.emojis_permitidos() from public, anon, authenticated;
revoke execute on function public.api(text, jsonb) from public, anon;
grant execute on function public.api(text, jsonb) to authenticated;
