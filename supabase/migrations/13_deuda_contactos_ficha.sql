-- 13: getDeudaContactos: nombre a mostrar = ficha (clientes/proveedores) si existe; si no, el mas usado
create or replace function app.l_get_deuda_contactos(p jsonb) returns jsonb
language sql stable set search_path = app, pg_catalog as $$
  with u as (
    select app.norm(cliente) k, cliente nombre, total - monto_pagado cli, 0::numeric prov, total tv, 0::numeric tc from app.pedidos
    union all select app.norm(cliente), cliente, -monto, 0, 0, 0 from app.pagos_clientes
    union all select app.norm(contraparte), contraparte, -monto, 0, 0, 0 from app.devoluciones where tipo = 'cliente'
    union all select app.norm(c.proveedor), c.proveedor, 0, t.total - c.monto_pagado, 0, t.total
      from app.compras c cross join lateral (select coalesce(sum(i.total),0) total from app.compra_items i where i.compra_id = c.compra_id) t
    union all select app.norm(proveedor), proveedor, 0, -monto, 0, 0 from app.pagos_proveedores
    union all select app.norm(contraparte), contraparte, 0, -monto, 0, 0 from app.devoluciones where tipo = 'proveedor'
  ),
  tot as (
    select k, sum(cli) cli, sum(prov) prov, sum(tv) tv, sum(tc) tc from u where k <> '' group by k
  ),
  usado as (
    select distinct on (k) k, nombre from (
      select k, nombre, count(*) n from u where k <> '' group by k, nombre
    ) z order by k, n desc, nombre
  )
  select coalesce(jsonb_agg(jsonb_build_object('contacto',g.contacto,'neto',g.cli - g.prov,'debe_cliente',g.cli,
         'debe_proveedor',g.prov,'total_ventas',g.tv,'total_compras',g.tc) order by (g.cli - g.prov) desc, g.contacto), '[]'::jsonb)
  from (
    select coalesce(
             (select btrim(c.nombre || ' ' || c.apellido) from app.clientes c where app.norm(c.nombre || ' ' || c.apellido) = t.k order by c.id limit 1),
             (select pr.nombre from app.proveedores pr where app.norm(pr.nombre) = t.k order by pr.id limit 1),
             us.nombre) contacto,
           t.cli, t.prov, t.tv, t.tc
    from tot t join usado us on us.k = t.k
  ) g
  where abs(g.cli - g.prov) > 0.01
$$;
