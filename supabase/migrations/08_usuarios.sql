-- 08: usuarios. Dominio del frontend: quesos.invalid. El nombre sale solo del email (antes de '@').
create or replace function app.trg_nuevo_usuario() returns trigger
language plpgsql security definer set search_path = app, pg_catalog as $$
declare v_nombre text;
begin
  v_nombre := app.limpiar(initcap(split_part(coalesce(new.email,''), '@', 1)));
  if v_nombre is null or v_nombre = '' then v_nombre := 'Usuario'; end if;
  begin
    insert into app.perfiles (user_id, nombre) values (new.id, v_nombre);
  exception when unique_violation then
    insert into app.perfiles (user_id, nombre) values (new.id, v_nombre || ' ' || left(new.id::text, 4));
  end;
  return new;
end $$;

create unique index if not exists perfiles_nombre_norm_uq on app.perfiles (app.norm(nombre));

create or replace function app.l_listar_usuarios(_uid uuid) returns jsonb
language plpgsql stable set search_path = app, pg_catalog as $$
declare _rol text;
begin
  select rol into _rol from app.perfiles where user_id = _uid;
  if _rol is distinct from 'admin' then raise exception 'Solo administradores'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('nombre', f.nombre, 'email', u.email, 'rol', f.rol, 'activo', f.activo)
                                    order by f.creado, f.nombre), '[]'::jsonb)
          from app.perfiles f left join auth.users u on u.id = f.user_id);
end $$;

create or replace function app.e_activar_usuario(p jsonb, _uid uuid) returns jsonb
language plpgsql set search_path = app, pg_catalog as $$
declare _rol text; v_email text := lower(btrim(coalesce(p->>'email', ''))); v_act boolean; v_nuevo_rol text := nullif(btrim(coalesce(p->>'rol','')), '');
        v_ids uuid[]; v_id uuid; v_nombre text;
begin
  select rol into _rol from app.perfiles where user_id = _uid;
  if _rol is distinct from 'admin' then raise exception 'Solo administradores'; end if;
  if v_email = '' then raise exception 'Falta el email'; end if;
  if p->>'activo' is null then raise exception 'Falta el campo activo'; end if;
  v_act := (p->>'activo')::boolean;
  if v_nuevo_rol is not null and v_nuevo_rol not in ('admin','operador') then raise exception 'Rol inválido'; end if;
  select array_agg(f.user_id) into v_ids from app.perfiles f join auth.users u on u.id = f.user_id where lower(u.email) = v_email;
  if v_ids is null or cardinality(v_ids) <> 1 then raise exception 'Usuario no encontrado: %', v_email; end if;
  v_id := v_ids[1];
  if v_id = _uid and (v_act is not true or (v_nuevo_rol is not null and v_nuevo_rol <> 'admin')) then
    raise exception 'No podés desactivarte ni quitarte el rol de administrador a vos mismo';
  end if;
  update app.perfiles f set activo = v_act, rol = coalesce(v_nuevo_rol, f.rol) where f.user_id = v_id returning f.nombre into v_nombre;
  return jsonb_build_object('mensaje', 'Usuario ' || v_nombre || ' ' || case when v_act then 'activado' else 'desactivado' end);
end $$;
