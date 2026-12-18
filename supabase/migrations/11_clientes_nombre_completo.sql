-- 11: editarCliente / eliminarCliente por nombre completo (Contrato C)
create or replace function app.buscar_cliente(p jsonb) returns bigint
language plpgsql stable set search_path = app, pg_catalog as $$
declare v_n text := coalesce(app.limpiar(p->>'nombre'), ''); v_a text := app.limpiar(p->>'apellido'); v_id bigint; v_cnt int;
begin
  if v_n = '' then raise exception 'Nombre obligatorio'; end if;
  if p->>'apellido' is not null then
    select c.id into v_id from app.clientes c where app.norm(c.nombre || ' ' || c.apellido) = app.norm(v_n || ' ' || v_a);
    if v_id is null then raise exception 'Cliente no encontrado: %', btrim(v_n || ' ' || v_a); end if;
    return v_id;
  end if;
  select c.id into v_id from app.clientes c where app.norm(c.nombre || ' ' || c.apellido) = app.norm(v_n);
  if v_id is not null then return v_id; end if;
  select count(*), min(c.id) into v_cnt, v_id from app.clientes c where app.norm(c.nombre) = app.norm(v_n);
  if v_cnt > 1 then raise exception 'Hay varios clientes con ese nombre, indicá el apellido'; end if;
  if v_cnt = 0 then raise exception 'Cliente no encontrado: %', v_n; end if;
  return v_id;
end $$;

create or replace function app.e_editar_cliente(p jsonb, op text) returns jsonb
language plpgsql set search_path = app, pg_catalog as $$
declare v_id bigint := app.buscar_cliente(p);
begin
  if p->>'celular' is not null then
    update app.clientes set celular = btrim(p->>'celular') where id = v_id;
  end if;
  return jsonb_build_object('mensaje', 'Cliente actualizado');
end $$;

create or replace function app.e_eliminar_cliente(p jsonb, op text) returns jsonb
language plpgsql set search_path = app, pg_catalog as $$
declare v_id bigint := app.buscar_cliente(p); v_nom text;
begin
  delete from app.clientes where id = v_id returning btrim(nombre || ' ' || apellido) into v_nom;
  return jsonb_build_object('mensaje', 'Cliente eliminado: ' || v_nom);
end $$;
