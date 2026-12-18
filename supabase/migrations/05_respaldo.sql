-- 05_respaldo: public.respaldo(token) para el script nocturno de Google.
-- El hash del token (app.config.respaldo_token_sha256) NO se inserta aqui: se carga aparte.

create or replace function public.respaldo(token text) returns jsonb
language plpgsql security definer set search_path = public, app, extensions, pg_temp as $$
declare v_h text;
begin
  select c.valor into v_h from app.config c where c.clave = 'respaldo_token_sha256';
  if v_h is null or token is null or encode(extensions.digest(token, 'sha256'), 'hex') <> v_h then
    raise exception 'No autorizado';
  end if;
  return jsonb_build_object(
    'generado', to_char(now() at time zone 'America/Montevideo', 'YYYY-MM-DD HH24:MI:SS'),
    'tablas', jsonb_build_object(
      'Productos', (select coalesce(jsonb_agg(jsonb_build_object('nombre',x.nombre,'unidad',x.unidad,'precio',x.precio,
          'precio_costo',x.precio_costo,'proveedor',x.proveedor,'stock',x.stock) order by x.id), '[]'::jsonb) from app.productos x),
      'Pedidos', (select coalesce(jsonb_agg(jsonb_build_object('pedido_id',x.pedido_id,'fecha',to_char(x.fecha,'YYYY-MM-DD'),
          'cliente',x.cliente,'forma_pago',x.forma_pago,'monto_pagado',x.monto_pagado,'total',x.total,
          'descripcion',x.descripcion,'operador',x.operador) order by x.fecha, x.creado, x.pedido_id), '[]'::jsonb) from app.pedidos x),
      'Ventas', (select coalesce(jsonb_agg(jsonb_build_object('id',i.id,'pedido_id',i.pedido_id,'producto',i.producto,
          'cantidad',i.cantidad,'precio_unitario',i.precio_unitario,'subtotal',i.subtotal) order by pe.fecha, pe.creado, pe.pedido_id, i.orden, i.id), '[]'::jsonb)
          from app.pedido_items i join app.pedidos pe on pe.pedido_id = i.pedido_id),
      'Pagos Clientes', (select coalesce(jsonb_agg(jsonb_build_object('id',x.id,'fecha',to_char(x.fecha,'YYYY-MM-DD'),
          'cliente',x.cliente,'monto',x.monto,'nota',x.nota,'operador',x.operador) order by x.fecha, x.creado, x.id), '[]'::jsonb) from app.pagos_clientes x),
      'Compras', (select coalesce(jsonb_agg(y.j order by y.fecha, y.creado, y.compra_id, y.orden, y.id), '[]'::jsonb)
          from (select c.fecha, c.creado, c.compra_id, i.orden, i.id,
                  jsonb_build_object('id',i.id,'fecha',to_char(c.fecha,'YYYY-MM-DD'),'proveedor',c.proveedor,
                    'producto_insumo',i.producto,'cantidad',i.cantidad,'costo_unitario',i.costo_unitario,'total',i.total,
                    'forma_pago',c.forma_pago,
                    'monto_pagado',case when row_number() over (partition by c.compra_id order by i.orden, i.id) = 1 then c.monto_pagado else 0 end,
                    'operador',c.operador,'compra_id',c.compra_id) j
                from app.compras c join app.compra_items i on i.compra_id = c.compra_id) y),
      'Pagos Proveedores', (select coalesce(jsonb_agg(jsonb_build_object('id',x.id,'fecha',to_char(x.fecha,'YYYY-MM-DD'),
          'proveedor',x.proveedor,'monto',x.monto,'operador',x.operador) order by x.fecha, x.creado, x.id), '[]'::jsonb) from app.pagos_proveedores x),
      'Clientes', (select coalesce(jsonb_agg(jsonb_build_object('nombre',x.nombre,'apellido',x.apellido,'celular',x.celular) order by x.id), '[]'::jsonb) from app.clientes x),
      'Proveedores', (select coalesce(jsonb_agg(jsonb_build_object('nombre',x.nombre,'contacto',x.contacto) order by x.id), '[]'::jsonb) from app.proveedores x),
      'Devoluciones', (select coalesce(jsonb_agg(jsonb_build_object('id',x.id,'fecha',to_char(x.fecha,'YYYY-MM-DD'),'tipo',x.tipo,
          'contraparte',x.contraparte,'referencia_id',x.referencia_id,'producto',x.producto,'cantidad',x.cantidad,'monto',x.monto,
          'motivo',x.motivo,'resolucion',x.resolucion,'operador',x.operador) order by x.fecha, x.creado, x.id), '[]'::jsonb) from app.devoluciones x),
      'Ajustes Stock', (select coalesce(jsonb_agg(jsonb_build_object('fecha',to_char(x.fecha,'YYYY-MM-DD'),'producto',x.producto,
          'modo',x.modo,'anterior',x.anterior,'nueva',x.nueva,'motivo',x.motivo,'operador',x.operador) order by x.id), '[]'::jsonb) from app.ajustes_stock x),
      'Auditoria', (select coalesce(jsonb_agg(z.j order by z.id), '[]'::jsonb)
          from (select a.id, jsonb_build_object('timestamp',to_char(a.ts at time zone 'America/Montevideo','YYYY-MM-DD HH24:MI:SS'),
                  'fecha',to_char(a.fecha,'YYYY-MM-DD'),'accion',a.accion,'detalle',coalesce(a.detalle,''),'operador',coalesce(a.operador,'')) j
                from app.auditoria a order by a.id desc limit 5000) z),
      'Operadores', (select coalesce(jsonb_agg(jsonb_build_object('nombre',f.nombre) order by f.creado, f.nombre), '[]'::jsonb) from app.perfiles f where f.activo)
    ));
end $$;

revoke execute on function public.respaldo(text) from public;
grant execute on function public.respaldo(text) to anon, authenticated;
