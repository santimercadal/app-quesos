-- 12: editarPedido: venta a credito exige cliente
do $mig$
declare v_def text;
begin
  v_def := pg_get_functiondef('app.e_editar_pedido(jsonb,text)'::regprocedure);
  if v_def not like '%Para ventas a crédito el cliente es obligatorio%' then
    v_def := replace(v_def,
      E'  v_total := r.total; v_desc := r.descripcion;',
      E'  if v_fp = ''crédito'' and coalesce(v_cli, '''') = '''' then raise exception ''Para ventas a crédito el cliente es obligatorio''; end if;\n  v_total := r.total; v_desc := r.descripcion;');
    if v_def not like '%Para ventas a crédito el cliente es obligatorio%' then raise exception 'no se pudo parchear'; end if;
    execute v_def;
  end if;
end $mig$;
