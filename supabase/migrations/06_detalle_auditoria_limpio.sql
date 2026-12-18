-- 06: el detalle de auditoria usa nombres limpios (sin espacios dobles). Mismo cambio ya reflejado en 04.
create or replace function app.detalle_auditoria(a text, p jsonb, r jsonb) returns text
language plpgsql stable set search_path = app, pg_catalog as $$
declare v_prods text; v_items jsonb;
begin
  case a
    when 'registrarPedido' then
      return 'Venta a ' || coalesce(nullif(app.limpiar(p->>'cliente'), ''), 'consumidor final') || ' por ' || app.money(app.num(p->>'total'))
             || case when p->>'forma_pago' is not null then ' (' || (p->>'forma_pago') || ')' else '' end;
    when 'registrarCompra' then
      v_items := app.items_compra_de(p);
      select string_agg(coalesce(e.value->>'producto', e.value->>'producto_insumo'), ', ' order by e.ord)
        into v_prods from jsonb_array_elements(v_items) with ordinality as e(value, ord);
      return 'Compra a ' || coalesce(nullif(app.limpiar(p->>'proveedor'), ''), '?') || ': ' || coalesce(v_prods, '')
             || ' por ' || app.money(app.sum_json(v_items, 'total'));
    when 'registrarPagoCliente' then
      return 'Cobro a ' || coalesce(nullif(app.limpiar(p->>'cliente'), ''), '?') || ' por ' || app.money(app.num(p->>'monto'));
    when 'registrarPagoProveedor' then
      return 'Pago a ' || coalesce(nullif(app.limpiar(p->>'proveedor'), ''), '?') || ' por ' || app.money(app.num(p->>'monto'));
    when 'registrarDevolucion' then
      return 'Devolución ' || case when p->>'tipo' = 'cliente' then 'de ' else 'a ' end
             || coalesce(nullif(app.limpiar(p->>'contraparte'), ''), '?') || ': ' || coalesce(app.limpiar(p->>'producto'), '') || ' por ' || app.money(app.num(p->>'monto'));
    else
      return coalesce(r->>'mensaje', a);
  end case;
end $$;
