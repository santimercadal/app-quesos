-- 02_funciones_lectura: helpers y acciones de lectura (misma forma JSON que el Apps Script)

create or replace function app.fecha(t text) returns date
language plpgsql stable set search_path = pg_catalog as $$
begin
  if t is null or btrim(t) = '' then return null; end if;
  return btrim(t)::date;
exception when others then
  raise exception 'Fecha inválida: %', t;
end $$;

create or replace function app.num(t text) returns numeric
language plpgsql immutable set search_path = pg_catalog as $$
declare v numeric;
begin
  if t is null or btrim(t) = '' then return null; end if;
  v := btrim(t)::numeric;
  if v::text in ('NaN','Infinity','-Infinity') then return null; end if;
  return v;
exception when others then
  return null;
end $$;

create or replace function app.sum_json(items jsonb, k text) returns numeric
language sql immutable set search_path = app, pg_catalog as $$
  select coalesce(sum(app.num(e->>k)), 0) from jsonb_array_elements(items) e
$$;

-- formato tipo toLocaleString('es-AR'): $4.870 / $1.234,5
create or replace function app.money(n numeric) returns text
language plpgsql immutable set search_path = pg_catalog as $$
declare a numeric := abs(coalesce(n,0)); s text; f text;
begin
  s := regexp_replace(trunc(a)::text, '(\d)(?=(\d{3})+$)', '\1.', 'g');
  f := rtrim(substr(to_char(round(a - trunc(a), 3), 'FM0.000'), 3), '0');
  return '$' || case when n < 0 then '-' else '' end || s || case when f <> '' then ',' || f else '' end;
end $$;

create or replace function app.productos_json() returns jsonb
language sql stable set search_path = app, pg_catalog as $$
  select coalesce(jsonb_agg(jsonb_build_object('nombre',nombre,'unidad',unidad,'precio',precio,
         'precio_costo',precio_costo,'proveedor',proveedor,'stock',stock) order by id), '[]'::jsonb)
  from app.productos
$$;

create or replace function app.pedidos_json(desde date, hasta date, rev boolean default false) returns jsonb
language sql stable set search_path = app, pg_catalog as $$
  select coalesce(jsonb_agg(x.j order by case when rev then -x.rn else x.rn end), '[]'::jsonb)
  from (
    select row_number() over (order by p.fecha, p.creado, p.pedido_id) rn,
      jsonb_build_object('pedido_id',p.pedido_id,'fecha',to_char(p.fecha,'YYYY-MM-DD'),'cliente',p.cliente,
        'forma_pago',p.forma_pago,'monto_pagado',p.monto_pagado,'total',p.total,'descripcion',p.descripcion,
        'operador',p.operador,
        'items',(select coalesce(jsonb_agg(jsonb_build_object('id',i.id,'pedido_id',i.pedido_id,'producto',i.producto,
                   'cantidad',i.cantidad,'precio_unitario',i.precio_unitario,'subtotal',i.subtotal) order by i.orden, i.id), '[]'::jsonb)
                 from app.pedido_items i where i.pedido_id = p.pedido_id)) j
    from app.pedidos p
    where (desde is null or p.fecha >= desde) and (hasta is null or p.fecha <= hasta)
  ) x
$$;

create or replace function app.pagos_cli_json(desde date, hasta date, rev boolean default false) returns jsonb
language sql stable set search_path = app, pg_catalog as $$
  select coalesce(jsonb_agg(x.j order by case when rev then -x.rn else x.rn end), '[]'::jsonb)
  from (
    select row_number() over (order by p.fecha, p.creado, p.id) rn,
      jsonb_build_object('id',p.id,'fecha',to_char(p.fecha,'YYYY-MM-DD'),'cliente',p.cliente,'monto',p.monto,
                         'nota',p.nota,'operador',p.operador) j
    from app.pagos_clientes p
    where (desde is null or p.fecha >= desde) and (hasta is null or p.fecha <= hasta)
  ) x
$$;

create or replace function app.compras_json(desde date, hasta date) returns jsonb
language sql stable set search_path = app, pg_catalog as $$
  select jsonb_build_object('compras', coalesce(jsonb_agg(x.j order by x.rn), '[]'::jsonb),
                            'total', coalesce(sum(x.tot), 0), 'cantidad', count(*))
  from (
    select row_number() over (order by c.fecha, c.creado, c.compra_id) rn, t.total tot,
      jsonb_build_object('compra_id',c.compra_id,'id',c.compra_id,'fecha',to_char(c.fecha,'YYYY-MM-DD'),
        'proveedor',c.proveedor,'forma_pago',c.forma_pago,'monto_pagado',c.monto_pagado,'total',t.total,'items',t.items) j
    from app.compras c
    cross join lateral (
      select coalesce(sum(i.total),0) total,
             coalesce(jsonb_agg(jsonb_build_object('id',i.id,'producto_insumo',i.producto,'cantidad',i.cantidad,
               'costo_unitario',i.costo_unitario,'total',i.total) order by i.orden, i.id), '[]'::jsonb) items
      from app.compra_items i where i.compra_id = c.compra_id) t
    where (desde is null or c.fecha >= desde) and (hasta is null or c.fecha <= hasta)
  ) x
$$;

create or replace function app.devoluciones_json(desde date, hasta date, v_tipo text) returns jsonb
language sql stable set search_path = app, pg_catalog as $$
  select jsonb_build_object('devoluciones', coalesce(jsonb_agg(x.j order by -x.rn), '[]'::jsonb),
    'total_pendiente', coalesce(sum(x.monto) filter (where x.resolucion = 'pendiente'), 0),
    'total_acreditado', coalesce(sum(x.monto) filter (where x.resolucion <> 'pendiente'), 0),
    'cantidad', count(*))
  from (
    select row_number() over (order by d.fecha, d.creado, d.id) rn, d.monto, d.resolucion,
      jsonb_build_object('id',d.id,'fecha',to_char(d.fecha,'YYYY-MM-DD'),'tipo',d.tipo,'contraparte',d.contraparte,
        'referencia_id',d.referencia_id,'producto',d.producto,'cantidad',d.cantidad,'monto',d.monto,
        'motivo',d.motivo,'resolucion',d.resolucion,'operador',d.operador) j
    from app.devoluciones d
    where (desde is null or d.fecha >= desde) and (hasta is null or d.fecha <= hasta)
      and (v_tipo is null or v_tipo = '' or d.tipo = v_tipo)
  ) x
$$;

-- lecturas simples
create or replace function app.l_get_productos(p jsonb) returns jsonb
language sql stable set search_path = app, pg_catalog as $$ select app.productos_json() $$;

create or replace function app.l_get_stock(p jsonb) returns jsonb
language sql stable set search_path = app, pg_catalog as $$ select app.productos_json() $$;

create or replace function app.l_get_clientes(p jsonb) returns jsonb
language sql stable set search_path = app, pg_catalog as $$
  select coalesce(jsonb_agg(jsonb_build_object('nombre',x.nombre,'apellido',x.apellido,'celular',x.celular)
         order by x.nombre collate "und-x-icu", x.apellido), '[]'::jsonb)
  from (
    select c.nombre, c.apellido, c.celular from app.clientes c
    union all
    select y.cliente, ''::text, ''::text from (
      select distinct on (app.norm(p2.cliente)) p2.cliente from app.pedidos p2
      where p2.cliente <> '' and not exists (select 1 from app.clientes c where app.norm(c.nombre || ' ' || c.apellido) = app.norm(p2.cliente))
      order by app.norm(p2.cliente), p2.cliente) y
  ) x
$$;

create or replace function app.l_get_proveedores(p jsonb) returns jsonb
language sql stable set search_path = app, pg_catalog as $$
  select coalesce(jsonb_agg(jsonb_build_object('nombre',x.nombre,'contacto',x.contacto)
         order by x.nombre collate "und-x-icu"), '[]'::jsonb)
  from (
    select v.nombre, v.contacto from app.proveedores v
    union all
    select y.proveedor, ''::text from (
      select distinct on (app.norm(c.proveedor)) c.proveedor from app.compras c
      where c.proveedor <> '' and not exists (select 1 from app.proveedores v where app.norm(v.nombre) = app.norm(c.proveedor))
      order by app.norm(c.proveedor), c.proveedor) y
  ) x
$$;

create or replace function app.l_get_operadores(p jsonb) returns jsonb
language sql stable set search_path = app, pg_catalog as $$
  select coalesce(jsonb_agg(nombre order by creado, nombre), '[]'::jsonb) from app.perfiles where activo
$$;

create or replace function app.l_get_ventas_hoy(p jsonb) returns jsonb
language sql stable set search_path = app, pg_catalog as $$
  with h as (select app.hoy() d),
  a as (select coalesce(sum(monto),0) s from app.pagos_clientes, h where fecha = h.d),
  v as (select coalesce(sum(total),0) t, coalesce(sum(monto_pagado),0) c, count(*) n from app.pedidos, h where fecha = h.d)
  select jsonb_build_object(
    'pedidos', app.pedidos_json(h.d, h.d, true),
    'total_ventas', v.t,
    'total_cobrado', v.c + a.s,
    'pagos_clientes', app.pagos_cli_json(h.d, h.d, true),
    'total_abonos', a.s,
    'cantidad', v.n)
  from h, a, v
$$;

create or replace function app.l_get_ventas(p jsonb) returns jsonb
language sql stable set search_path = app, pg_catalog as $$
  with r as (select app.fecha(p->>'desde') d, app.fecha(p->>'hasta') h)
  select jsonb_build_object('pedidos', app.pedidos_json(r.d, r.h, false),
    'total', (select coalesce(sum(total),0) from app.pedidos x where (r.d is null or x.fecha >= r.d) and (r.h is null or x.fecha <= r.h)),
    'cantidad', (select count(*) from app.pedidos x where (r.d is null or x.fecha >= r.d) and (r.h is null or x.fecha <= r.h)))
  from r
$$;

create or replace function app.l_get_compras(p jsonb) returns jsonb
language sql stable set search_path = app, pg_catalog as $$
  select app.compras_json(app.fecha(p->>'desde'), app.fecha(p->>'hasta'))
$$;

create or replace function app.l_get_devoluciones(p jsonb) returns jsonb
language sql stable set search_path = app, pg_catalog as $$
  select app.devoluciones_json(app.fecha(p->>'desde'), app.fecha(p->>'hasta'), p->>'tipo')
$$;

create or replace function app.l_get_ganancia(p jsonb) returns jsonb
language plpgsql stable set search_path = app, pg_catalog as $$
declare
  d date := app.fecha(p->>'desde'); h date := app.fecha(p->>'hasta');
  v_ventas numeric; v_cant_v int; v_compras numeric; v_cant_c int; v_dp numeric; v_dc numeric; v_ab numeric;
  v_cogs numeric; v_red numeric; v_vn numeric; v_cn numeric;
begin
  select coalesce(sum(total),0), count(*) into v_ventas, v_cant_v from app.pedidos
    where (d is null or fecha >= d) and (h is null or fecha <= h);
  select coalesce(sum(i.total),0), count(distinct c.compra_id) into v_compras, v_cant_c
    from app.compras c join app.compra_items i on i.compra_id = c.compra_id
    where (d is null or c.fecha >= d) and (h is null or c.fecha <= h);
  -- compras sin items cuentan en cantidad
  select v_cant_c + count(*) into v_cant_c from app.compras c
    where not exists (select 1 from app.compra_items i where i.compra_id = c.compra_id)
      and (d is null or c.fecha >= d) and (h is null or c.fecha <= h);
  select coalesce(sum(monto) filter (where tipo='proveedor'),0), coalesce(sum(monto) filter (where tipo='cliente'),0)
    into v_dp, v_dc from app.devoluciones where (d is null or fecha >= d) and (h is null or fecha <= h);
  select coalesce(sum(monto),0) into v_ab from app.pagos_clientes where (d is null or fecha >= d) and (h is null or fecha <= h);
  select coalesce(sum(i.cantidad * coalesce(pr.precio_costo,0)),0), coalesce(sum(i.subtotal - i.cantidad * i.precio_unitario),0)
    into v_cogs, v_red
    from app.pedidos p join app.pedido_items i on i.pedido_id = p.pedido_id
    left join app.productos pr on app.norm(pr.nombre) = app.norm(i.producto)
    where (d is null or p.fecha >= d) and (h is null or p.fecha <= h);
  v_vn := v_ventas - v_dc; v_cn := v_compras - v_dp;
  return jsonb_build_object(
    'desde', coalesce(to_char(d,'YYYY-MM-DD'),'inicio'),
    'hasta', coalesce(to_char(h,'YYYY-MM-DD'), to_char(app.hoy(),'YYYY-MM-DD')),
    'total_ventas', v_ventas, 'total_compras', v_compras, 'dev_a_proveedores', v_dp, 'dev_de_clientes', v_dc,
    'abonos_clientes', v_ab, 'ventas_netas', v_vn, 'compras_netas', v_cn, 'costo_mercaderia', v_cogs,
    'redondeo', v_red, 'ganancia_real', v_vn - v_cogs, 'ganancia', v_vn - v_cn,
    'cantidad_ventas', v_cant_v, 'cantidad_compras', v_cant_c);
end $$;

create or replace function app.l_get_deuda_contactos(p jsonb) returns jsonb
language sql stable set search_path = app, pg_catalog as $$
  select coalesce(jsonb_agg(jsonb_build_object('contacto',g.contacto,'neto',g.cli - g.prov,'debe_cliente',g.cli,
         'debe_proveedor',g.prov,'total_ventas',g.tv,'total_compras',g.tc) order by (g.cli - g.prov) desc, g.contacto), '[]'::jsonb)
  from (
    select min(nombre) contacto, sum(cli) cli, sum(prov) prov, sum(tv) tv, sum(tc) tc
    from (
      select app.norm(cliente) k, cliente nombre, total - monto_pagado cli, 0::numeric prov, total tv, 0::numeric tc from app.pedidos
      union all select app.norm(cliente), cliente, -monto, 0, 0, 0 from app.pagos_clientes
      union all select app.norm(contraparte), contraparte, -monto, 0, 0, 0 from app.devoluciones where tipo = 'cliente'
      union all select app.norm(c.proveedor), c.proveedor, 0, t.total - c.monto_pagado, 0, t.total
        from app.compras c cross join lateral (select coalesce(sum(i.total),0) total from app.compra_items i where i.compra_id = c.compra_id) t
      union all select app.norm(proveedor), proveedor, 0, -monto, 0, 0 from app.pagos_proveedores
      union all select app.norm(contraparte), contraparte, 0, -monto, 0, 0 from app.devoluciones where tipo = 'proveedor'
    ) u
    where k <> '' group by k
  ) g
  where abs(g.cli - g.prov) > 0.01
$$;

create or replace function app.l_get_historial_contacto(p jsonb) returns jsonb
language plpgsql stable set search_path = app, pg_catalog as $$
declare v_c text := nullif(btrim(coalesce(p->>'contacto','')), ''); k text; r jsonb; v_saldo numeric;
begin
  if v_c is null then raise exception 'Contacto obligatorio'; end if;
  k := app.norm(v_c);
  with mov as (
    select pe.fecha, 1 rk, pe.creado, pe.pedido_id sid, (pe.total - pe.monto_pagado) delta,
      jsonb_build_object('tipo','venta','fecha',to_char(pe.fecha,'YYYY-MM-DD'),'id',pe.pedido_id,
        'descripcion',coalesce(nullif(pe.descripcion,''),'Venta'),'delta',pe.total - pe.monto_pagado,
        'total',pe.total,'pagado',pe.monto_pagado,
        'items',(select coalesce(jsonb_agg(jsonb_build_object('id',i.id,'pedido_id',i.pedido_id,'producto',i.producto,
                   'cantidad',i.cantidad,'precio_unitario',i.precio_unitario,'subtotal',i.subtotal) order by i.orden, i.id), '[]'::jsonb)
                 from app.pedido_items i where i.pedido_id = pe.pedido_id)) j
    from app.pedidos pe where app.norm(pe.cliente) = k
    union all
    select pc.fecha, 2, pc.creado, pc.id, -pc.monto,
      jsonb_build_object('tipo','pago_cli','fecha',to_char(pc.fecha,'YYYY-MM-DD'),'id',pc.id,
        'descripcion',coalesce(nullif(pc.nota,''),'Pago recibido'),'delta',-pc.monto)
    from app.pagos_clientes pc where app.norm(pc.cliente) = k
    union all
    select c.fecha, 3, c.creado, c.compra_id, -(t.total - c.monto_pagado),
      jsonb_build_object('tipo','compra','fecha',to_char(c.fecha,'YYYY-MM-DD'),'id',c.compra_id,
        'descripcion','Compra: ' || t.detalle,'delta',-(t.total - c.monto_pagado),'total',t.total,'pagado',c.monto_pagado,'items',t.items)
    from app.compras c
    cross join lateral (
      select coalesce(sum(i.total),0) total,
             coalesce(string_agg(i.producto || ' · ' || trim_scale(i.cantidad)::text, ', ' order by i.orden, i.id), '') detalle,
             coalesce(jsonb_agg(jsonb_build_object('producto',i.producto,'producto_insumo',i.producto,'cantidad',i.cantidad,
               'costo_unitario',i.costo_unitario,'total',i.total) order by i.orden, i.id), '[]'::jsonb) items
      from app.compra_items i where i.compra_id = c.compra_id) t
    where app.norm(c.proveedor) = k
    union all
    select pp.fecha, 4, pp.creado, pp.id, pp.monto,
      jsonb_build_object('tipo','pago_prov','fecha',to_char(pp.fecha,'YYYY-MM-DD'),'id',pp.id,
        'descripcion','Pago que le hiciste','delta',pp.monto)
    from app.pagos_proveedores pp where app.norm(pp.proveedor) = k
    union all
    select d.fecha, 5, d.creado, d.id, -d.monto,
      jsonb_build_object('tipo','dev_cli','fecha',to_char(d.fecha,'YYYY-MM-DD'),'id',d.id,
        'descripcion','Devolución de cliente: ' || d.producto,'delta',-d.monto)
    from app.devoluciones d where app.norm(d.contraparte) = k and d.tipo = 'cliente'
    union all
    select d.fecha, 6, d.creado, d.id, d.monto,
      jsonb_build_object('tipo','dev_prov','fecha',to_char(d.fecha,'YYYY-MM-DD'),'id',d.id,
        'descripcion','Devolución a proveedor: ' || d.producto,'delta',d.monto)
    from app.devoluciones d where app.norm(d.contraparte) = k and d.tipo = 'proveedor'
  ), ord as (
    select j, delta, fecha, rk, creado, sid,
           sum(delta) over (order by fecha, rk, creado, sid rows between unbounded preceding and current row) saldo
    from mov
  )
  select coalesce(jsonb_agg(j || jsonb_build_object('saldo', saldo) order by fecha, rk, creado, sid), '[]'::jsonb),
         coalesce(sum(delta), 0)
    into r, v_saldo from ord;
  return jsonb_build_object('contacto', v_c, 'movimientos', r, 'saldo_total', v_saldo);
end $$;

create or replace function app.l_get_auditoria(p jsonb) returns jsonb
language sql stable set search_path = app, pg_catalog as $$
  with r as (select app.fecha(p->>'desde') d, app.fecha(p->>'hasta') h)
  select jsonb_build_object('movimientos', coalesce(jsonb_agg(x.j order by x.id desc), '[]'::jsonb))
  from (
    select a.id, jsonb_build_object('timestamp', to_char(a.ts at time zone 'America/Montevideo','YYYY-MM-DD HH24:MI:SS'),
      'fecha', to_char(a.fecha,'YYYY-MM-DD'), 'accion', a.accion, 'detalle', coalesce(a.detalle,''), 'operador', coalesce(a.operador,'')) j
    from app.auditoria a, r
    where (r.d is null or a.fecha >= r.d) and (r.h is null or a.fecha <= r.h)
    order by a.id desc limit 1000
  ) x
$$;

-- combinados
create or replace function app.l_get_bootstrap(p jsonb) returns jsonb
language sql stable set search_path = app, pg_catalog as $$
  select jsonb_build_object('productos', app.productos_json(), 'clientes', app.l_get_clientes(p),
    'proveedores', app.l_get_proveedores(p), 'operadores', app.l_get_operadores(p))
$$;

create or replace function app.l_get_inicio(p jsonb) returns jsonb
language sql stable set search_path = app, pg_catalog as $$
  select jsonb_build_object('ventas', app.l_get_ventas_hoy(p), 'compras', app.compras_json(app.hoy(), app.hoy()))
$$;

create or replace function app.l_get_reporte(p jsonb) returns jsonb
language sql stable set search_path = app, pg_catalog as $$
  select jsonb_build_object('ganancia', app.l_get_ganancia(p), 'ventas', app.l_get_ventas(p),
    'compras', app.l_get_compras(p), 'contactos', app.l_get_deuda_contactos(p))
$$;
