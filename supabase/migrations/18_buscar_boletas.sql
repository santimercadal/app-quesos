-- 18: buscador de boletas.
-- Para volver a mandar la boleta de una venta de cualquier día (no solo la de hoy)
-- hace falta buscar ventas viejas por nombre del cliente o por número de venta,
-- de a poco (paginado) y sin traer todo el historial al teléfono.
--
--   buscarBoletas {q?, desde?, hasta?, limite?, offset?}
--     q       -> parte del nombre del cliente (sin importar mayúsculas ni tildes) o del número de venta
--     desde / hasta -> 'YYYY-MM-DD'; si vienen mal escritas, 'Fecha inválida'
--     limite  -> cuántas devolver (1 a 50, por defecto 20)
--     offset  -> cuántas saltear (0 a 100000, por defecto 0)
--   Devuelve {"boletas": [...], "hay_mas": true|false}, de la más nueva a la más vieja.
--   Cada boleta tiene EXACTAMENTE la misma forma que las ventas de getVentas
--   (app.pedidos_json), así el frontend la pasa directo al ticket.
--
-- Es una lectura: no pasa por la auditoría ni toma el candado (igual que getSesion).
-- Si esta migración todavía no está aplicada, el frontend (js/boletas.js) se arregla
-- solo: usa getVentas y filtra en el teléfono. Se puede subir la app antes que esto.
-- El resto de public.api es igual a la versión de 16_emoji_operador.sql.

create or replace function app.l_buscar_boletas(p jsonb) returns jsonb
language plpgsql stable set search_path = app, pg_catalog as $$
declare
  v_q      text := left(btrim(coalesce(p->>'q', '')), 80);
  v_desde  date;
  v_hasta  date;
  v_lim    int;
  v_off    int;
  v_nq     text;
  v_pq     text;
  v_filas  jsonb;
  v_n      int;
  -- La búsqueda ignora tildes ("dona" encuentra "Doña"), como el buscador del teléfono.
  v_con    constant text := 'áàâäãéèêëíìîïóòôöõúùûüñç';
  v_sin    constant text := 'aaaaaeeeeiiiiooooouuuunc';
begin
  begin
    v_desde := nullif(btrim(coalesce(p->>'desde', '')), '')::date;
    v_hasta := nullif(btrim(coalesce(p->>'hasta', '')), '')::date;
  exception when others then
    raise exception 'Fecha inválida';
  end;

  begin
    v_lim := coalesce(nullif(p->>'limite', '')::numeric, 20)::int;
  exception when others then v_lim := 20; end;
  begin
    v_off := coalesce(nullif(p->>'offset', '')::numeric, 0)::int;
  exception when others then v_off := 0; end;
  v_lim := greatest(1, least(50, v_lim));
  v_off := greatest(0, least(100000, v_off));

  -- Se escapan \ % _ para que se busquen como texto común y no como comodines.
  if v_q <> '' then
    v_nq := replace(replace(replace(translate(app.norm(v_q), v_con, v_sin), '\', '\\'), '%', '\%'), '_', '\_');
    v_pq := replace(replace(replace(v_q, '\', '\\'), '%', '\%'), '_', '\_');
  end if;

  -- Primero se elige la página (solo columnas del pedido, con WHERE + ORDER BY + OFFSET + LIMIT)
  -- y recién después se arma el JSON con los ítems. Si el JSON se armara en el mismo SELECT
  -- que un row_number(), Postgres lo calcularía para TODAS las ventas que coinciden antes
  -- de cortar la página (con "Todas" y sin texto, el historial entero).
  -- Ojo: el filtro translate(app.norm(cliente)) no puede usar pedidos_cliente_idx (recorre la
  -- tabla entera); con el volumen de este negocio es aceptable.
  select coalesce(jsonb_agg(
      jsonb_build_object('pedido_id',s.pedido_id,'fecha',to_char(s.fecha,'YYYY-MM-DD'),'cliente',s.cliente,
        'forma_pago',s.forma_pago,'monto_pagado',s.monto_pagado,'total',s.total,'descripcion',s.descripcion,
        'operador',s.operador,
        'items',(select coalesce(jsonb_agg(jsonb_build_object('id',i.id,'pedido_id',i.pedido_id,'producto',i.producto,
                   'cantidad',i.cantidad,'precio_unitario',i.precio_unitario,'subtotal',i.subtotal) order by i.orden, i.id), '[]'::jsonb)
                 from app.pedido_items i where i.pedido_id = s.pedido_id))
      order by s.fecha desc, s.creado desc, s.pedido_id desc), '[]'::jsonb), count(*)
    into v_filas, v_n
  from (
    select p2.pedido_id, p2.fecha, p2.creado, p2.cliente, p2.forma_pago, p2.monto_pagado, p2.total,
           p2.descripcion, p2.operador
    from app.pedidos p2
    where (v_desde is null or p2.fecha >= v_desde)
      and (v_hasta is null or p2.fecha <= v_hasta)
      and (v_q = ''
           or translate(app.norm(p2.cliente), v_con, v_sin) like '%' || v_nq || '%' escape '\'
           or p2.pedido_id ilike '%' || v_pq || '%' escape '\')
    order by p2.fecha desc, p2.creado desc, p2.pedido_id desc
    offset v_off limit v_lim + 1
  ) s;

  -- Se pidió una de más solo para saber si hay otra página.
  if v_n > v_lim then
    v_filas := (select coalesce(jsonb_agg(e.v order by e.o), '[]'::jsonb)
                from jsonb_array_elements(v_filas) with ordinality e(v, o) where e.o <= v_lim);
    return jsonb_build_object('boletas', v_filas, 'hay_mas', true);
  end if;
  return jsonb_build_object('boletas', v_filas, 'hay_mas', false);
end $$;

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

  if accion = 'buscarBoletas' then return app.l_buscar_boletas(p); end if;

  return app.ejecutar(accion, p, v_nombre, v_uid);
end $$;

revoke execute on function app.l_buscar_boletas(jsonb) from public, anon, authenticated;
revoke execute on function public.api(text, jsonb) from public, anon;
grant execute on function public.api(text, jsonb) to authenticated;
