-- 10: respaldo paginado por tabla (Contrato B). Reemplaza public.respaldo(text); solo anon con EXECUTE.
drop function if exists public.respaldo(text);

create or replace function public.respaldo(token text, tabla text default null) returns jsonb
language plpgsql security definer set search_path = public, app, extensions, pg_temp as $$
declare v_h text; v_enc jsonb; v_filas jsonb;
        v_tablas text[] := array['Productos','Pedidos','Ventas','Pagos Clientes','Compras','Pagos Proveedores',
                                 'Clientes','Proveedores','Devoluciones','Ajustes Stock','Auditoria','Operadores'];
begin
  select c.valor into v_h from app.config c where c.clave = 'respaldo_token_sha256';
  if v_h is null or token is null or encode(extensions.digest(token, 'sha256'), 'hex') <> v_h then
    raise exception 'No autorizado';
  end if;
  if tabla is null then
    return jsonb_build_object('generado', to_char(now() at time zone 'America/Montevideo', 'YYYY-MM-DD HH24:MI:SS'),
                              'tablas', to_jsonb(v_tablas));
  end if;
  case tabla
    when 'Productos' then
      v_enc := '["nombre","unidad","precio","precio_costo","proveedor","stock"]';
      select coalesce(jsonb_agg(jsonb_build_array(x.nombre,x.unidad,x.precio,x.precio_costo,x.proveedor,x.stock) order by x.id), '[]') into v_filas from app.productos x;
    when 'Pedidos' then
      v_enc := '["pedido_id","fecha","cliente","forma_pago","monto_pagado","total","descripcion","operador"]';
      select coalesce(jsonb_agg(jsonb_build_array(x.pedido_id,to_char(x.fecha,'YYYY-MM-DD'),x.cliente,x.forma_pago,x.monto_pagado,x.total,x.descripcion,x.operador)
             order by x.fecha, x.creado, x.pedido_id), '[]') into v_filas from app.pedidos x;
    when 'Ventas' then
      v_enc := '["id","pedido_id","producto","cantidad","precio_unitario","subtotal"]';
      select coalesce(jsonb_agg(jsonb_build_array(i.id,i.pedido_id,i.producto,i.cantidad,i.precio_unitario,i.subtotal)
             order by pe.fecha, pe.creado, pe.pedido_id, i.orden, i.id), '[]') into v_filas
        from app.pedido_items i join app.pedidos pe on pe.pedido_id = i.pedido_id;
    when 'Pagos Clientes' then
      v_enc := '["id","fecha","cliente","monto","nota","operador"]';
      select coalesce(jsonb_agg(jsonb_build_array(x.id,to_char(x.fecha,'YYYY-MM-DD'),x.cliente,x.monto,x.nota,x.operador)
             order by x.fecha, x.creado, x.id), '[]') into v_filas from app.pagos_clientes x;
    when 'Compras' then
      v_enc := '["id","fecha","proveedor","producto_insumo","cantidad","costo_unitario","total","forma_pago","monto_pagado","operador","compra_id"]';
      select coalesce(jsonb_agg(y.j order by y.fecha, y.creado, y.compra_id, y.orden, y.id), '[]') into v_filas
        from (select c.fecha, c.creado, c.compra_id, i.orden, i.id,
                jsonb_build_array(i.id,to_char(c.fecha,'YYYY-MM-DD'),c.proveedor,i.producto,i.cantidad,i.costo_unitario,i.total,c.forma_pago,
                  case when row_number() over (partition by c.compra_id order by i.orden, i.id) = 1 then c.monto_pagado else 0 end,
                  c.operador,c.compra_id) j
              from app.compras c join app.compra_items i on i.compra_id = c.compra_id) y;
    when 'Pagos Proveedores' then
      v_enc := '["id","fecha","proveedor","monto","operador"]';
      select coalesce(jsonb_agg(jsonb_build_array(x.id,to_char(x.fecha,'YYYY-MM-DD'),x.proveedor,x.monto,x.operador)
             order by x.fecha, x.creado, x.id), '[]') into v_filas from app.pagos_proveedores x;
    when 'Clientes' then
      v_enc := '["nombre","apellido","celular"]';
      select coalesce(jsonb_agg(jsonb_build_array(x.nombre,x.apellido,x.celular) order by x.id), '[]') into v_filas from app.clientes x;
    when 'Proveedores' then
      v_enc := '["nombre","contacto"]';
      select coalesce(jsonb_agg(jsonb_build_array(x.nombre,x.contacto) order by x.id), '[]') into v_filas from app.proveedores x;
    when 'Devoluciones' then
      v_enc := '["id","fecha","tipo","contraparte","referencia_id","producto","cantidad","monto","motivo","resolucion","operador"]';
      select coalesce(jsonb_agg(jsonb_build_array(x.id,to_char(x.fecha,'YYYY-MM-DD'),x.tipo,x.contraparte,x.referencia_id,x.producto,x.cantidad,x.monto,x.motivo,x.resolucion,x.operador)
             order by x.fecha, x.creado, x.id), '[]') into v_filas from app.devoluciones x;
    when 'Ajustes Stock' then
      v_enc := '["fecha","producto","modo","anterior","nueva","motivo","operador"]';
      select coalesce(jsonb_agg(jsonb_build_array(to_char(x.fecha,'YYYY-MM-DD'),x.producto,x.modo,x.anterior,x.nueva,x.motivo,x.operador) order by x.id), '[]') into v_filas from app.ajustes_stock x;
    when 'Auditoria' then
      v_enc := '["timestamp","fecha","accion","detalle","operador"]';
      select coalesce(jsonb_agg(z.j order by z.id), '[]') into v_filas
        from (select a.id, jsonb_build_array(to_char(a.ts at time zone 'America/Montevideo','YYYY-MM-DD HH24:MI:SS'),to_char(a.fecha,'YYYY-MM-DD'),
                a.accion,coalesce(a.detalle,''),coalesce(a.operador,'')) j
              from app.auditoria a order by a.id desc limit 5000) z;
    when 'Operadores' then
      v_enc := '["nombre"]';
      select coalesce(jsonb_agg(jsonb_build_array(f.nombre) order by f.creado, f.nombre), '[]') into v_filas from app.perfiles f where f.activo;
    else
      raise exception 'Tabla desconocida';
  end case;
  return jsonb_build_object('tabla', tabla, 'encabezados', v_enc, 'filas', v_filas);
end $$;

revoke execute on function public.respaldo(text, text) from public, authenticated;
grant execute on function public.respaldo(text, text) to anon;
