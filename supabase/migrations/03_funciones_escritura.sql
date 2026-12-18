-- 03_funciones_escritura: helpers (canonicos, ids, stock) y acciones de escritura

create or replace function app.gen_id(pref text, tbl text, col text) returns text
language plpgsql volatile set search_path = app, pg_catalog as $$
declare v text; ex boolean; n int := 0;
begin
  loop
    v := pref || '-' || to_char(clock_timestamp() at time zone 'America/Montevideo', 'YYYYMMDD-HH24MISS')
         || '-' || (1000 + floor(random() * 9000))::int;
    execute format('select exists(select 1 from app.%I where %I = $1)', tbl, col) into ex using v;
    exit when not ex;
    n := n + 1;
    if n > 50 then raise exception 'No se pudo generar un id'; end if;
  end loop;
  return v;
end $$;

create or replace function app.pos(v numeric, nombre text) returns void
language plpgsql immutable set search_path = pg_catalog as $$
begin
  if v is null or v <= 0 then raise exception '% debe ser número positivo', nombre; end if;
end $$;

create or replace function app.canon_cliente(t text) returns text
language plpgsql set search_path = app, pg_catalog as $$
declare v text := app.limpiar(t); r text;
begin
  if v is null or v = '' then return ''; end if;
  select btrim(c.nombre || ' ' || c.apellido) into r from app.clientes c
    where app.norm(c.nombre || ' ' || c.apellido) = app.norm(v) limit 1;
  if r is not null then return r; end if;
  insert into app.clientes (nombre) values (v) on conflict do nothing;
  return v;
end $$;

create or replace function app.canon_proveedor(t text) returns text
language plpgsql set search_path = app, pg_catalog as $$
declare v text := app.limpiar(t); r text;
begin
  if v is null or v = '' then return ''; end if;
  select x.nombre into r from app.proveedores x where app.norm(x.nombre) = app.norm(v) limit 1;
  if r is not null then return r; end if;
  insert into app.proveedores (nombre) values (v) on conflict do nothing;
  return v;
end $$;

-- sin alta: devuelve el nombre del catalogo si existe, si no el texto limpio
create or replace function app.canon_producto(t text) returns text
language sql stable set search_path = app, pg_catalog as $$
  select coalesce((select x.nombre from app.productos x where app.norm(x.nombre) = app.norm(t) limit 1), app.limpiar(t))
$$;

create or replace function app.canon_prov_ref(t text) returns text
language sql stable set search_path = app, pg_catalog as $$
  select coalesce((select x.nombre from app.proveedores x where app.norm(x.nombre) = app.norm(t) limit 1), app.limpiar(t), '')
$$;

create or replace function app.mover_stock(prod text, delta numeric) returns void
language plpgsql set search_path = app, pg_catalog as $$
begin
  if prod is null or delta is null or delta = 0 then return; end if;
  update app.productos set stock = round(stock + delta, 3) where app.norm(nombre) = app.norm(prod);
end $$;

-- pasa todo el historial de los nombres "viejos" (ya normalizados) al nombre destino
create or replace function app.reasignar_contacto(v_tipo text, viejos text[], destino text) returns int
language plpgsql set search_path = app, pg_catalog as $$
declare n int := 0; k int;
begin
  if v_tipo = 'cliente' then
    update app.pedidos x set cliente = destino where app.norm(x.cliente) = any(viejos) and x.cliente <> destino;
    get diagnostics k = row_count; n := n + k;
    update app.pagos_clientes x set cliente = destino where app.norm(x.cliente) = any(viejos) and x.cliente <> destino;
    get diagnostics k = row_count; n := n + k;
    update app.devoluciones x set contraparte = destino where x.tipo = 'cliente' and app.norm(x.contraparte) = any(viejos) and x.contraparte <> destino;
    get diagnostics k = row_count; n := n + k;
  else
    update app.compras x set proveedor = destino where app.norm(x.proveedor) = any(viejos) and x.proveedor <> destino;
    get diagnostics k = row_count; n := n + k;
    update app.pagos_proveedores x set proveedor = destino where app.norm(x.proveedor) = any(viejos) and x.proveedor <> destino;
    get diagnostics k = row_count; n := n + k;
    update app.devoluciones x set contraparte = destino where x.tipo = 'proveedor' and app.norm(x.contraparte) = any(viejos) and x.contraparte <> destino;
    get diagnostics k = row_count; n := n + k;
    update app.productos x set proveedor = destino where app.norm(x.proveedor) = any(viejos) and x.proveedor <> destino;
    get diagnostics k = row_count; n := n + k;
  end if;
  return n;
end $$;

-- ---------- PRODUCTOS ----------
create or replace function app.e_agregar_producto(p jsonb, op text) returns jsonb
language plpgsql set search_path = app, pg_catalog as $$
declare v_n text := app.limpiar(p->>'nombre'); v_pr numeric := app.num(p->>'precio');
        v_pc numeric := coalesce(app.num(p->>'precio_costo'), 0); v_st numeric := coalesce(app.num(p->>'stock'), 0);
begin
  if coalesce(v_n, '') = '' then raise exception 'El nombre es obligatorio'; end if;
  if coalesce(p->>'unidad', '') not in ('kg', 'unidad') then raise exception 'Unidad debe ser kg o unidad'; end if;
  perform app.pos(v_pr, 'El precio');
  if v_pc < 0 then raise exception 'Costo no puede ser negativo'; end if;
  if exists (select 1 from app.productos x where app.norm(x.nombre) = app.norm(v_n)) then
    raise exception 'Ya existe ese producto. Usá Editar para modificarlo.';
  end if;
  insert into app.productos (nombre, unidad, precio, precio_costo, proveedor, stock)
  values (v_n, p->>'unidad', v_pr, v_pc, app.canon_prov_ref(p->>'proveedor'), round(v_st, 3));
  return jsonb_build_object('mensaje', 'Producto agregado: ' || v_n);
end $$;

create or replace function app.e_editar_producto(p jsonb, op text) returns jsonb
language plpgsql set search_path = app, pg_catalog as $$
declare v_id bigint; v_pr numeric; v_pc numeric;
begin
  if coalesce(app.limpiar(p->>'nombre'), '') = '' then raise exception 'Nombre obligatorio para editar'; end if;
  select x.id into v_id from app.productos x where app.norm(x.nombre) = app.norm(p->>'nombre') for update;
  if v_id is null then raise exception 'Producto no encontrado: %', p->>'nombre'; end if;
  if nullif(p->>'unidad', '') is not null and p->>'unidad' not in ('kg', 'unidad') then raise exception 'Unidad debe ser kg o unidad'; end if;
  if p->>'precio' is not null then v_pr := app.num(p->>'precio'); perform app.pos(v_pr, 'Precio'); end if;
  if p->>'precio_costo' is not null then
    v_pc := app.num(p->>'precio_costo');
    if v_pc is null or v_pc < 0 then raise exception 'Costo no puede ser negativo'; end if;
  end if;
  update app.productos x set
    unidad = coalesce(nullif(p->>'unidad', ''), x.unidad),
    precio = coalesce(v_pr, x.precio),
    precio_costo = coalesce(v_pc, x.precio_costo),
    proveedor = case when p->>'proveedor' is not null then app.canon_prov_ref(p->>'proveedor') else x.proveedor end
  where x.id = v_id;
  return jsonb_build_object('mensaje', 'Producto actualizado: ' || (p->>'nombre'));
end $$;

create or replace function app.e_renombrar_producto(p jsonb, op text) returns jsonb
language plpgsql set search_path = app, pg_catalog as $$
declare v_viejo text := app.norm(p->>'nombre'); v_nuevo text := app.limpiar(p->>'nombre_nuevo'); n int := 0; k int;
begin
  if coalesce(v_viejo, '') = '' or p->>'nombre_nuevo' is null or p->>'nombre_nuevo' = '' then
    raise exception 'nombre y nombre_nuevo obligatorios';
  end if;
  if v_nuevo = '' then raise exception 'El nombre nuevo no puede estar vacío'; end if;
  if exists (select 1 from app.productos x where app.norm(x.nombre) = app.norm(v_nuevo) and app.norm(x.nombre) <> v_viejo) then
    raise exception 'Ya existe un producto "%"', v_nuevo;
  end if;
  update app.productos x set nombre = v_nuevo where app.norm(x.nombre) = v_viejo;
  if not found then raise exception 'Producto no encontrado: %', p->>'nombre'; end if;
  update app.pedido_items x set producto = v_nuevo where app.norm(x.producto) = v_viejo; get diagnostics k = row_count; n := n + k;
  update app.compra_items x set producto = v_nuevo where app.norm(x.producto) = v_viejo; get diagnostics k = row_count; n := n + k;
  update app.devoluciones x set producto = v_nuevo where app.norm(x.producto) = v_viejo; get diagnostics k = row_count; n := n + k;
  update app.ajustes_stock x set producto = v_nuevo where app.norm(x.producto) = v_viejo;
  return jsonb_build_object('mensaje', 'Producto renombrado a "' || v_nuevo || '" (' || n || ' movimientos actualizados)');
end $$;

create or replace function app.e_ajustar_stock(p jsonb, op text) returns jsonb
language plpgsql set search_path = app, pg_catalog as $$
declare v_c numeric; r app.productos; v_modo text; v_nueva numeric;
begin
  if coalesce(app.limpiar(p->>'producto'), '') = '' then raise exception 'Producto obligatorio'; end if;
  v_c := app.num(p->>'cantidad');
  if v_c is null then raise exception 'Cantidad inválida'; end if;
  select * into r from app.productos x where app.norm(x.nombre) = app.norm(p->>'producto') for update;
  if not found then raise exception 'Producto no encontrado: %', p->>'producto'; end if;
  v_modo := case when p->>'modo' = 'set' then 'set' else 'delta' end;
  v_nueva := round(case when v_modo = 'set' then v_c else r.stock + v_c end, 3);
  update app.productos set stock = v_nueva where id = r.id;
  insert into app.ajustes_stock (fecha, producto, modo, anterior, nueva, motivo, operador)
  values (coalesce(app.fecha(p->>'fecha'), app.hoy()), r.nombre, v_modo, r.stock, v_nueva, coalesce(p->>'motivo', ''), coalesce(op, ''));
  return jsonb_build_object('mensaje', 'Stock de ' || (p->>'producto') || ': ' || trim_scale(r.stock)::text || ' → ' || trim_scale(v_nueva)::text,
                            'anterior', r.stock, 'nueva', v_nueva);
end $$;

-- ---------- PEDIDOS ----------
create or replace function app.insertar_items_pedido(v_pid text, items jsonb) returns text
language plpgsql set search_path = app, pg_catalog as $$
declare it jsonb; i int := 0; v_prod text; v_c numeric; v_pu numeric; v_s numeric; v_desc text[] := '{}';
begin
  for it in select e.value from jsonb_array_elements(items) e loop
    i := i + 1;
    v_prod := app.canon_producto(it->>'producto');
    if coalesce(v_prod, '') = '' then raise exception 'Cada producto del pedido debe tener nombre'; end if;
    v_c := app.num(it->>'cantidad');
    if v_c is null or v_c <= 0 then raise exception 'Cantidad debe ser número positivo'; end if;
    v_s := app.num(it->>'subtotal'); v_pu := app.num(it->>'precio_unitario');
    if v_s is null and v_pu is null then raise exception 'Cada producto debe tener precio'; end if;
    v_pu := coalesce(v_pu, v_s / v_c);
    v_s := coalesce(v_s, v_c * v_pu);
    insert into app.pedido_items (id, pedido_id, producto, cantidad, precio_unitario, subtotal, orden)
    values (app.gen_id('V', 'pedido_items', 'id'), v_pid, v_prod, v_c, v_pu, v_s, i);
    perform app.mover_stock(v_prod, -v_c);
    v_desc := v_desc || (v_prod || ' (' || round(v_c, 2)::text || ' ' || coalesce(nullif(it->>'unidad', ''), 'kg') || ')');
  end loop;
  return array_to_string(v_desc, ', ');
end $$;

create or replace function app.e_registrar_pedido(p jsonb, op text) returns jsonb
language plpgsql set search_path = app, pg_catalog as $$
declare v_total numeric; v_pag numeric; v_fp text; v_cli text; v_id text;
begin
  if jsonb_typeof(p->'items') is distinct from 'array' or jsonb_array_length(p->'items') = 0 then
    raise exception 'El pedido no tiene productos';
  end if;
  v_total := app.num(p->>'total');
  if v_total is null or v_total <= 0 then raise exception 'El total debe ser número positivo'; end if;
  v_pag := coalesce(app.num(p->>'monto_pagado'), 0);
  if v_pag < 0 then raise exception 'El monto pagado no puede ser negativo'; end if;
  if round(v_pag, 2) > round(v_total, 2) then raise exception 'El monto pagado no puede superar el total'; end if;
  v_fp := p->>'forma_pago';
  if v_fp is null or v_fp not in ('efectivo', 'transferencia', 'crédito') then raise exception 'Forma de pago inválida'; end if;
  if v_fp = 'crédito' and coalesce(app.limpiar(p->>'cliente'), '') = '' then
    raise exception 'Para ventas a crédito el cliente es obligatorio';
  end if;
  if abs(app.sum_json(p->'items', 'subtotal') - v_total) > 1 then
    raise exception 'El total no coincide con la suma de los productos';
  end if;
  v_cli := app.canon_cliente(p->>'cliente');
  v_id := app.gen_id('P', 'pedidos', 'pedido_id');
  insert into app.pedidos (pedido_id, fecha, cliente, forma_pago, monto_pagado, total, descripcion, operador)
  values (v_id, coalesce(app.fecha(p->>'fecha'), app.hoy()), v_cli, v_fp, v_pag, v_total, coalesce(p->>'descripcion', ''), coalesce(op, ''));
  perform app.insertar_items_pedido(v_id, p->'items');
  return jsonb_build_object('pedido_id', v_id, 'mensaje', 'Pedido registrado: ' || v_id);
end $$;

create or replace function app.e_editar_pedido(p jsonb, op text) returns jsonb
language plpgsql set search_path = app, pg_catalog as $$
declare v_id text := p->>'pedido_id'; r app.pedidos; v_fecha date; v_cli text; v_fp text; v_total numeric; v_desc text; v_pag numeric; o record;
begin
  if coalesce(v_id, '') = '' then raise exception 'pedido_id obligatorio'; end if;
  select * into r from app.pedidos x where x.pedido_id = v_id for update;
  if not found then raise exception 'Pedido no encontrado: %', v_id; end if;
  v_fecha := coalesce(app.fecha(p->>'fecha'), r.fecha);
  v_cli := case when p->>'cliente' is null then r.cliente else app.canon_cliente(p->>'cliente') end;
  v_fp := coalesce(nullif(p->>'forma_pago', ''), r.forma_pago);
  if v_fp not in ('efectivo', 'transferencia', 'crédito') then raise exception 'Forma de pago inválida'; end if;
  v_total := r.total; v_desc := r.descripcion;
  if jsonb_typeof(p->'items') = 'array' then
    if jsonb_array_length(p->'items') = 0 then raise exception 'El pedido debe tener al menos un producto'; end if;
    for o in select i.producto, i.cantidad from app.pedido_items i where i.pedido_id = v_id loop
      perform app.mover_stock(o.producto, o.cantidad);
    end loop;
    delete from app.pedido_items where pedido_id = v_id;
    v_desc := app.insertar_items_pedido(v_id, p->'items');
    select coalesce(sum(i.subtotal), 0) into v_total from app.pedido_items i where i.pedido_id = v_id;
    if v_total <= 0 then raise exception 'El total debe ser número positivo'; end if;
  end if;
  v_pag := r.monto_pagado;
  if p->>'monto_pagado' is not null then
    v_pag := app.num(p->>'monto_pagado');
    if v_pag is null or v_pag < 0 then raise exception 'Monto pagado no puede ser negativo'; end if;
  end if;
  if round(v_pag, 2) > round(v_total, 2) then
    raise exception 'Monto pagado no puede superar el total (%)', trim_scale(v_total)::text;
  end if;
  update app.pedidos x set fecha = v_fecha, cliente = v_cli, forma_pago = v_fp, total = v_total,
         descripcion = v_desc, monto_pagado = v_pag where x.pedido_id = v_id;
  return jsonb_build_object('mensaje', 'Pedido actualizado: ' || v_id);
end $$;

create or replace function app.e_eliminar_pedido(p jsonb, op text) returns jsonb
language plpgsql set search_path = app, pg_catalog as $$
declare v_id text := p->>'pedido_id'; o record;
begin
  if coalesce(v_id, '') = '' then raise exception 'pedido_id obligatorio'; end if;
  perform 1 from app.pedidos x where x.pedido_id = v_id for update;
  if not found then raise exception 'Pedido no encontrado: %', v_id; end if;
  for o in select i.producto, i.cantidad from app.pedido_items i where i.pedido_id = v_id loop
    perform app.mover_stock(o.producto, o.cantidad);
  end loop;
  delete from app.pedidos where pedido_id = v_id;
  return jsonb_build_object('mensaje', 'Pedido eliminado: ' || v_id);
end $$;

-- ---------- COMPRAS ----------
create or replace function app.insertar_items_compra(v_cid text, items jsonb) returns void
language plpgsql set search_path = app, pg_catalog as $$
declare it jsonb; i int := 0; v_prod text; v_c numeric; v_t numeric; v_costo numeric;
begin
  for it in select e.value from jsonb_array_elements(items) e loop
    i := i + 1;
    v_prod := app.canon_producto(coalesce(it->>'producto', it->>'producto_insumo'));
    if coalesce(v_prod, '') = '' then raise exception 'Cada línea de la compra debe tener producto'; end if;
    v_c := coalesce(app.num(it->>'cantidad'), 0);
    if v_c < 0 then raise exception 'Cantidad no puede ser negativo'; end if;
    v_t := coalesce(app.num(it->>'total'), 0);
    v_costo := coalesce(nullif(app.num(it->>'costo_unitario'), 0), case when v_c > 0 then v_t / v_c else 0 end);
    insert into app.compra_items (id, compra_id, producto, cantidad, costo_unitario, total, orden)
    values (app.gen_id('C', 'compra_items', 'id'), v_cid, v_prod, v_c, v_costo, v_t, i);
    perform app.mover_stock(v_prod, v_c);
  end loop;
end $$;

create or replace function app.items_compra_de(p jsonb) returns jsonb
language sql immutable set search_path = pg_catalog as $$
  select case when jsonb_typeof(p->'items') = 'array' and jsonb_array_length(p->'items') > 0 then p->'items'
         else jsonb_build_array(jsonb_build_object('producto', p->>'producto_insumo', 'cantidad', p->'cantidad',
                'total', p->'total', 'costo_unitario', p->'costo_unitario')) end
$$;

create or replace function app.e_registrar_compra(p jsonb, op text) returns jsonb
language plpgsql set search_path = app, pg_catalog as $$
declare v_items jsonb := app.items_compra_de(p); v_total numeric; v_pag numeric; v_prov text; v_id text;
begin
  if coalesce(app.limpiar(p->>'proveedor'), '') = '' then raise exception 'Proveedor obligatorio'; end if;
  if exists (select 1 from jsonb_array_elements(v_items) e where coalesce(app.limpiar(coalesce(e->>'producto', e->>'producto_insumo')), '') = '') then
    raise exception 'Cada línea de la compra debe tener producto';
  end if;
  v_total := app.sum_json(v_items, 'total');
  perform app.pos(v_total, 'Total');
  v_pag := coalesce(app.num(p->>'monto_pagado'), 0);
  if v_pag < 0 then raise exception 'Monto pagado no puede ser negativo'; end if;
  if round(v_pag, 2) > round(v_total, 2) then raise exception 'Monto pagado no puede superar el total'; end if;
  v_prov := app.canon_proveedor(p->>'proveedor');
  v_id := app.gen_id('C', 'compras', 'compra_id');
  insert into app.compras (compra_id, fecha, proveedor, forma_pago, monto_pagado, operador)
  values (v_id, coalesce(app.fecha(p->>'fecha'), app.hoy()), v_prov, coalesce(nullif(p->>'forma_pago', ''), 'efectivo'), v_pag, coalesce(op, ''));
  perform app.insertar_items_compra(v_id, v_items);
  return jsonb_build_object('id', v_id, 'compra_id', v_id, 'mensaje', 'Compra registrada: ' || v_id);
end $$;

create or replace function app.e_editar_compra_grupo(p jsonb, op text) returns jsonb
language plpgsql set search_path = app, pg_catalog as $$
declare v_id text := p->>'compra_id'; r app.compras; v_total numeric; v_pag numeric; v_prov text; o record;
begin
  if coalesce(v_id, '') = '' then raise exception 'compra_id obligatorio'; end if;
  if jsonb_typeof(p->'items') is distinct from 'array' or jsonb_array_length(p->'items') = 0 then
    raise exception 'La compra debe tener al menos un producto';
  end if;
  select * into r from app.compras x where x.compra_id = v_id for update;
  if not found then raise exception 'Compra no encontrada: %', v_id; end if;
  v_total := app.sum_json(p->'items', 'total');
  perform app.pos(v_total, 'Total');
  v_pag := r.monto_pagado;
  if p->>'monto_pagado' is not null then v_pag := app.num(p->>'monto_pagado'); end if;
  if v_pag is null or v_pag < 0 then raise exception 'Monto pagado no puede ser negativo'; end if;
  if round(v_pag, 2) > round(v_total, 2) then raise exception 'Monto pagado no puede superar el total'; end if;
  v_prov := case when p->>'proveedor' is not null then app.canon_proveedor(p->>'proveedor') else r.proveedor end;
  if v_prov = '' then raise exception 'Proveedor obligatorio'; end if;
  for o in select i.producto, i.cantidad from app.compra_items i where i.compra_id = v_id loop
    perform app.mover_stock(o.producto, -o.cantidad);
  end loop;
  delete from app.compra_items where compra_id = v_id;
  perform app.insertar_items_compra(v_id, p->'items');
  update app.compras x set fecha = coalesce(app.fecha(p->>'fecha'), x.fecha), proveedor = v_prov,
         forma_pago = coalesce(nullif(p->>'forma_pago', ''), x.forma_pago), monto_pagado = v_pag
  where x.compra_id = v_id;
  return jsonb_build_object('mensaje', 'Compra actualizada: ' || v_id);
end $$;

create or replace function app.e_eliminar_compra_grupo(p jsonb, op text) returns jsonb
language plpgsql set search_path = app, pg_catalog as $$
declare v_id text := p->>'compra_id'; o record;
begin
  if coalesce(v_id, '') = '' then raise exception 'compra_id obligatorio'; end if;
  perform 1 from app.compras x where x.compra_id = v_id for update;
  if not found then raise exception 'Compra no encontrada: %', v_id; end if;
  for o in select i.producto, i.cantidad from app.compra_items i where i.compra_id = v_id loop
    perform app.mover_stock(o.producto, -o.cantidad);
  end loop;
  delete from app.compras where compra_id = v_id;
  return jsonb_build_object('mensaje', 'Compra eliminada: ' || v_id);
end $$;

-- ---------- PAGOS ----------
create or replace function app.e_registrar_pago_cliente(p jsonb, op text) returns jsonb
language plpgsql set search_path = app, pg_catalog as $$
declare v_m numeric := app.num(p->>'monto'); v_id text; v_cli text;
begin
  if coalesce(app.limpiar(p->>'cliente'), '') = '' then raise exception 'Cliente obligatorio'; end if;
  perform app.pos(v_m, 'El monto');
  v_cli := app.canon_cliente(p->>'cliente');
  v_id := app.gen_id('PC', 'pagos_clientes', 'id');
  insert into app.pagos_clientes (id, fecha, cliente, monto, nota, operador)
  values (v_id, coalesce(app.fecha(p->>'fecha'), app.hoy()), v_cli, v_m, coalesce(p->>'nota', ''), coalesce(op, ''));
  return jsonb_build_object('id', v_id, 'mensaje', 'Abono registrado');
end $$;

create or replace function app.e_registrar_pago_proveedor(p jsonb, op text) returns jsonb
language plpgsql set search_path = app, pg_catalog as $$
declare v_m numeric := app.num(p->>'monto'); v_id text; v_prov text;
begin
  if coalesce(app.limpiar(p->>'proveedor'), '') = '' then raise exception 'Proveedor obligatorio'; end if;
  perform app.pos(v_m, 'El monto');
  v_prov := app.canon_proveedor(p->>'proveedor');
  v_id := app.gen_id('PP', 'pagos_proveedores', 'id');
  insert into app.pagos_proveedores (id, fecha, proveedor, monto, operador)
  values (v_id, coalesce(app.fecha(p->>'fecha'), app.hoy()), v_prov, v_m, coalesce(op, ''));
  return jsonb_build_object('id', v_id, 'mensaje', 'Pago a proveedor registrado');
end $$;

create or replace function app.e_editar_pago_cliente(p jsonb, op text) returns jsonb
language plpgsql set search_path = app, pg_catalog as $$
declare v_m numeric;
begin
  if coalesce(p->>'id', '') = '' then raise exception 'id obligatorio'; end if;
  perform 1 from app.pagos_clientes x where x.id = p->>'id' for update;
  if not found then raise exception 'Pago no encontrado: %', p->>'id'; end if;
  if p->>'monto' is not null then v_m := app.num(p->>'monto'); perform app.pos(v_m, 'Monto'); end if;
  update app.pagos_clientes x set fecha = coalesce(app.fecha(p->>'fecha'), x.fecha), monto = coalesce(v_m, x.monto),
         nota = coalesce(p->>'nota', x.nota) where x.id = p->>'id';
  return jsonb_build_object('mensaje', 'Pago actualizado');
end $$;

create or replace function app.e_eliminar_pago_cliente(p jsonb, op text) returns jsonb
language plpgsql set search_path = app, pg_catalog as $$
begin
  if coalesce(p->>'id', '') = '' then raise exception 'id obligatorio'; end if;
  delete from app.pagos_clientes where id = p->>'id';
  if not found then raise exception 'Pago no encontrado: %', p->>'id'; end if;
  return jsonb_build_object('mensaje', 'Pago eliminado');
end $$;

create or replace function app.e_editar_pago_proveedor(p jsonb, op text) returns jsonb
language plpgsql set search_path = app, pg_catalog as $$
declare v_m numeric;
begin
  if coalesce(p->>'id', '') = '' then raise exception 'id obligatorio'; end if;
  perform 1 from app.pagos_proveedores x where x.id = p->>'id' for update;
  if not found then raise exception 'Pago no encontrado: %', p->>'id'; end if;
  if p->>'monto' is not null then v_m := app.num(p->>'monto'); perform app.pos(v_m, 'Monto'); end if;
  update app.pagos_proveedores x set fecha = coalesce(app.fecha(p->>'fecha'), x.fecha), monto = coalesce(v_m, x.monto)
  where x.id = p->>'id';
  return jsonb_build_object('mensaje', 'Pago actualizado');
end $$;

create or replace function app.e_eliminar_pago_proveedor(p jsonb, op text) returns jsonb
language plpgsql set search_path = app, pg_catalog as $$
begin
  if coalesce(p->>'id', '') = '' then raise exception 'id obligatorio'; end if;
  delete from app.pagos_proveedores where id = p->>'id';
  if not found then raise exception 'Pago no encontrado: %', p->>'id'; end if;
  return jsonb_build_object('mensaje', 'Pago eliminado');
end $$;

-- ---------- DEVOLUCIONES ----------
create or replace function app.e_registrar_devolucion(p jsonb, op text) returns jsonb
language plpgsql set search_path = app, pg_catalog as $$
declare v_t text := p->>'tipo'; v_c numeric := app.num(p->>'cantidad'); v_m numeric := app.num(p->>'monto');
        v_res text := coalesce(nullif(p->>'resolucion', ''), 'pendiente'); v_cp text; v_id text;
begin
  if v_t is null or v_t not in ('proveedor', 'cliente') then raise exception 'Tipo debe ser "proveedor" o "cliente"'; end if;
  if coalesce(app.limpiar(p->>'contraparte'), '') = '' then raise exception 'Nombre del proveedor/cliente obligatorio'; end if;
  if coalesce(app.limpiar(p->>'producto'), '') = '' then raise exception 'Producto obligatorio'; end if;
  perform app.pos(v_c, 'Cantidad');
  perform app.pos(v_m, 'Monto');
  if coalesce(app.limpiar(p->>'motivo'), '') = '' then raise exception 'Motivo obligatorio'; end if;
  if v_res not in ('pendiente', 'acreditado', 'devuelto_dinero') then
    raise exception 'Resolución inválida. Usá: pendiente, acreditado o devuelto_dinero';
  end if;
  v_cp := case v_t when 'cliente' then app.canon_cliente(p->>'contraparte') else app.canon_proveedor(p->>'contraparte') end;
  v_id := app.gen_id('DEV', 'devoluciones', 'id');
  insert into app.devoluciones (id, fecha, tipo, contraparte, referencia_id, producto, cantidad, monto, motivo, resolucion, operador)
  values (v_id, coalesce(app.fecha(p->>'fecha'), app.hoy()), v_t, v_cp, coalesce(btrim(p->>'referencia_id'), ''),
          app.canon_producto(p->>'producto'), v_c, v_m, btrim(p->>'motivo'), v_res, coalesce(op, ''));
  return jsonb_build_object('id', v_id, 'mensaje', 'Devolución registrada: ' || v_id);
end $$;

create or replace function app.e_resolver_devolucion(p jsonb, op text) returns jsonb
language plpgsql set search_path = app, pg_catalog as $$
begin
  if coalesce(p->>'id', '') = '' then raise exception 'ID de devolución obligatorio'; end if;
  if p->>'resolucion' is null or p->>'resolucion' not in ('pendiente', 'acreditado', 'devuelto_dinero') then
    raise exception 'Resolución inválida. Usá: pendiente, acreditado o devuelto_dinero';
  end if;
  update app.devoluciones set resolucion = p->>'resolucion' where id = p->>'id';
  if not found then raise exception 'Devolución no encontrada: %', p->>'id'; end if;
  return jsonb_build_object('mensaje', 'Devolución ' || (p->>'id') || ' marcada como: ' || (p->>'resolucion'));
end $$;

create or replace function app.e_editar_devolucion(p jsonb, op text) returns jsonb
language plpgsql set search_path = app, pg_catalog as $$
declare r app.devoluciones; v_t text; v_cp text; v_c numeric; v_m numeric;
begin
  if coalesce(p->>'id', '') = '' then raise exception 'id obligatorio'; end if;
  select * into r from app.devoluciones x where x.id = p->>'id' for update;
  if not found then raise exception 'Devolución no encontrada: %', p->>'id'; end if;
  v_t := coalesce(p->>'tipo', r.tipo);
  if v_t not in ('proveedor', 'cliente') then raise exception 'Tipo debe ser "proveedor" o "cliente"'; end if;
  v_cp := r.contraparte;
  if p->>'contraparte' is not null or v_t <> r.tipo then
    if coalesce(app.limpiar(coalesce(p->>'contraparte', r.contraparte)), '') = '' then
      raise exception 'Nombre del proveedor/cliente obligatorio';
    end if;
    v_cp := case v_t when 'cliente' then app.canon_cliente(coalesce(p->>'contraparte', r.contraparte))
                     else app.canon_proveedor(coalesce(p->>'contraparte', r.contraparte)) end;
  end if;
  if p->>'cantidad' is not null then v_c := app.num(p->>'cantidad'); perform app.pos(v_c, 'Cantidad'); end if;
  if p->>'monto' is not null then v_m := app.num(p->>'monto'); perform app.pos(v_m, 'Monto'); end if;
  if p->>'resolucion' is not null and p->>'resolucion' not in ('pendiente', 'acreditado', 'devuelto_dinero') then
    raise exception 'Resolución inválida';
  end if;
  update app.devoluciones x set fecha = coalesce(app.fecha(p->>'fecha'), x.fecha), tipo = v_t, contraparte = v_cp,
    referencia_id = coalesce(btrim(p->>'referencia_id'), x.referencia_id),
    producto = case when p->>'producto' is not null then app.canon_producto(p->>'producto') else x.producto end,
    cantidad = coalesce(v_c, x.cantidad), monto = coalesce(v_m, x.monto),
    motivo = coalesce(p->>'motivo', x.motivo), resolucion = coalesce(p->>'resolucion', x.resolucion)
  where x.id = p->>'id';
  return jsonb_build_object('mensaje', 'Devolución actualizada');
end $$;

create or replace function app.e_eliminar_devolucion(p jsonb, op text) returns jsonb
language plpgsql set search_path = app, pg_catalog as $$
begin
  if coalesce(p->>'id', '') = '' then raise exception 'id obligatorio'; end if;
  delete from app.devoluciones where id = p->>'id';
  if not found then raise exception 'Devolución no encontrada: %', p->>'id'; end if;
  return jsonb_build_object('mensaje', 'Devolución eliminada');
end $$;

-- ---------- CLIENTES ----------
create or replace function app.e_agregar_cliente(p jsonb, op text) returns jsonb
language plpgsql set search_path = app, pg_catalog as $$
declare v_n text := app.limpiar(p->>'nombre'); v_a text := coalesce(app.limpiar(p->>'apellido'), '');
begin
  if coalesce(v_n, '') = '' then raise exception 'El nombre es obligatorio'; end if;
  if exists (select 1 from app.clientes c where app.norm(c.nombre || ' ' || c.apellido) = app.norm(v_n || ' ' || v_a)) then
    raise exception 'Ya existe un cliente con ese nombre';
  end if;
  insert into app.clientes (nombre, apellido, celular) values (v_n, v_a, coalesce(btrim(p->>'celular'), ''));
  return jsonb_build_object('mensaje', 'Cliente agregado: ' || v_n);
end $$;

create or replace function app.e_editar_cliente(p jsonb, op text) returns jsonb
language plpgsql set search_path = app, pg_catalog as $$
declare r app.clientes; v_ap text; v_cel text; v_old text; v_new text;
begin
  if coalesce(app.limpiar(p->>'nombre'), '') = '' then raise exception 'Nombre obligatorio'; end if;
  select * into r from app.clientes c
   where app.norm(c.nombre || ' ' || c.apellido) = app.norm(p->>'nombre') or app.norm(c.nombre) = app.norm(p->>'nombre')
   order by (app.norm(c.nombre || ' ' || c.apellido) = app.norm(p->>'nombre')) desc, c.id limit 1;
  if not found then raise exception 'Cliente no encontrado: %', p->>'nombre'; end if;
  v_ap := case when p->>'apellido' is not null then app.limpiar(p->>'apellido') else r.apellido end;
  v_cel := case when p->>'celular' is not null then btrim(p->>'celular') else r.celular end;
  v_old := btrim(r.nombre || ' ' || r.apellido);
  v_new := btrim(r.nombre || ' ' || v_ap);
  if app.norm(v_new) <> app.norm(v_old) and exists (select 1 from app.clientes c where app.norm(c.nombre || ' ' || c.apellido) = app.norm(v_new)) then
    raise exception 'Ya existe un cliente con ese nombre';
  end if;
  update app.clientes set apellido = v_ap, celular = v_cel where id = r.id;
  if v_new <> v_old then perform app.reasignar_contacto('cliente', array[app.norm(v_old)], v_new); end if;
  return jsonb_build_object('mensaje', 'Cliente actualizado');
end $$;

create or replace function app.e_eliminar_cliente(p jsonb, op text) returns jsonb
language plpgsql set search_path = app, pg_catalog as $$
declare v_id bigint;
begin
  if coalesce(app.limpiar(p->>'nombre'), '') = '' then raise exception 'Nombre obligatorio'; end if;
  select c.id into v_id from app.clientes c
   where app.norm(c.nombre || ' ' || c.apellido) = app.norm(p->>'nombre') or app.norm(c.nombre) = app.norm(p->>'nombre')
   order by (app.norm(c.nombre || ' ' || c.apellido) = app.norm(p->>'nombre')) desc, c.id limit 1;
  if v_id is null then raise exception 'Cliente no encontrado: %', p->>'nombre'; end if;
  delete from app.clientes where id = v_id;
  return jsonb_build_object('mensaje', 'Cliente eliminado: ' || (p->>'nombre'));
end $$;

create or replace function app.e_renombrar_cliente(p jsonb, op text) returns jsonb
language plpgsql set search_path = app, pg_catalog as $$
declare v_viejo text := app.norm(btrim(coalesce(p->>'nombre', '') || ' ' || coalesce(p->>'apellido', '')));
        v_nn text := coalesce(app.limpiar(p->>'nombre_nuevo'), ''); v_na text := coalesce(app.limpiar(p->>'apellido_nuevo'), '');
        v_nf text; n int;
begin
  if v_nn = '' then raise exception 'El nombre no puede estar vacío'; end if;
  v_nf := btrim(v_nn || ' ' || v_na);
  if exists (select 1 from app.clientes c where app.norm(c.nombre || ' ' || c.apellido) = app.norm(v_nf)
             and app.norm(c.nombre || ' ' || c.apellido) <> v_viejo) then
    raise exception 'Ya existe un cliente "%"', v_nf;
  end if;
  update app.clientes c set nombre = v_nn, apellido = v_na where app.norm(c.nombre || ' ' || c.apellido) = v_viejo;
  if not found then
    insert into app.clientes (nombre, apellido) values (v_nn, v_na) on conflict do nothing;
  end if;
  n := app.reasignar_contacto('cliente', array[v_viejo], v_nf);
  return jsonb_build_object('mensaje', 'Cliente renombrado a "' || v_nf || '" (' || n || ' referencias actualizadas)');
end $$;

-- ---------- PROVEEDORES ----------
create or replace function app.e_agregar_proveedor(p jsonb, op text) returns jsonb
language plpgsql set search_path = app, pg_catalog as $$
declare v_n text := app.limpiar(p->>'nombre');
begin
  if coalesce(v_n, '') = '' then raise exception 'El nombre es obligatorio'; end if;
  if exists (select 1 from app.proveedores x where app.norm(x.nombre) = app.norm(v_n)) then
    raise exception 'Ya existe ese proveedor';
  end if;
  insert into app.proveedores (nombre, contacto) values (v_n, coalesce(btrim(p->>'contacto'), ''));
  return jsonb_build_object('mensaje', 'Proveedor agregado: ' || v_n);
end $$;

create or replace function app.e_editar_proveedor(p jsonb, op text) returns jsonb
language plpgsql set search_path = app, pg_catalog as $$
begin
  if coalesce(app.limpiar(p->>'nombre'), '') = '' then raise exception 'Nombre obligatorio'; end if;
  update app.proveedores x set contacto = coalesce(btrim(p->>'contacto'), x.contacto) where app.norm(x.nombre) = app.norm(p->>'nombre');
  if not found then raise exception 'Proveedor no encontrado: %', p->>'nombre'; end if;
  return jsonb_build_object('mensaje', 'Proveedor actualizado');
end $$;

create or replace function app.e_eliminar_proveedor(p jsonb, op text) returns jsonb
language plpgsql set search_path = app, pg_catalog as $$
begin
  if coalesce(app.limpiar(p->>'nombre'), '') = '' then raise exception 'Nombre obligatorio'; end if;
  delete from app.proveedores x where app.norm(x.nombre) = app.norm(p->>'nombre');
  if not found then raise exception 'Proveedor no encontrado: %', p->>'nombre'; end if;
  return jsonb_build_object('mensaje', 'Proveedor eliminado: ' || (p->>'nombre'));
end $$;

create or replace function app.e_renombrar_proveedor(p jsonb, op text) returns jsonb
language plpgsql set search_path = app, pg_catalog as $$
declare v_viejo text := app.norm(p->>'nombre'); v_nuevo text := coalesce(app.limpiar(p->>'nombre_nuevo'), ''); n int;
begin
  if coalesce(v_viejo, '') = '' or coalesce(p->>'nombre_nuevo', '') = '' then raise exception 'nombre y nombre_nuevo obligatorios'; end if;
  if v_nuevo = '' then raise exception 'El nombre nuevo no puede estar vacío'; end if;
  if exists (select 1 from app.proveedores x where app.norm(x.nombre) = app.norm(v_nuevo) and app.norm(x.nombre) <> v_viejo) then
    raise exception 'Ya existe un proveedor "%"', v_nuevo;
  end if;
  update app.proveedores x set nombre = v_nuevo where app.norm(x.nombre) = v_viejo;
  if not found then insert into app.proveedores (nombre) values (v_nuevo) on conflict do nothing; end if;
  n := app.reasignar_contacto('proveedor', array[v_viejo], v_nuevo);
  return jsonb_build_object('mensaje', 'Proveedor renombrado a "' || v_nuevo || '" (' || n || ' referencias actualizadas)');
end $$;

-- ---------- FUSIONAR ----------
create or replace function app.e_fusionar_contactos(p jsonb, op text) returns jsonb
language plpgsql set search_path = app, pg_catalog as $$
declare v_t text := p->>'tipo'; v_canon text := coalesce(app.limpiar(p->>'canonico'), ''); v_dest text;
        v_abs text[]; v_n int; v_b int;
begin
  if v_t is null or v_t not in ('cliente', 'proveedor') then raise exception 'tipo debe ser "cliente" o "proveedor"'; end if;
  if v_canon = '' then raise exception 'Falta la cuenta de referencia'; end if;
  if jsonb_typeof(p->'absorbidos') is distinct from 'array' or jsonb_array_length(p->'absorbidos') = 0 then
    raise exception 'No elegiste ninguna cuenta para fusionar';
  end if;
  select coalesce(array_agg(distinct app.norm(e)) filter (where app.norm(e) <> '' and app.norm(e) <> app.norm(v_canon)), '{}')
    into v_abs from jsonb_array_elements_text(p->'absorbidos') e;
  if cardinality(v_abs) = 0 then raise exception 'Las cuentas elegidas son la misma que la de referencia'; end if;
  v_dest := case v_t when 'cliente' then app.canon_cliente(v_canon) else app.canon_proveedor(v_canon) end;
  v_n := app.reasignar_contacto(v_t, v_abs || app.norm(v_dest), v_dest);
  if v_t = 'cliente' then
    delete from app.clientes c where app.norm(c.nombre || ' ' || c.apellido) = any(v_abs);
  else
    delete from app.proveedores x where app.norm(x.nombre) = any(v_abs);
  end if;
  get diagnostics v_b = row_count;
  return jsonb_build_object('celdas_reescritas', v_n, 'filas_borradas', v_b,
    'mensaje', v_n || ' movimientos pasados a "' || v_dest || '" y ' || v_b || ' ficha(s) borrada(s)');
end $$;
