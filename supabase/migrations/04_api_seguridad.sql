-- 04_api_seguridad: despachador app.ejecutar, public.api, grants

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

-- Despachador. Recibe operador y user_id ya resueltos (public.api los obtiene de la sesion).
create or replace function app.ejecutar(_accion text, _p jsonb, _operador text, _uid uuid) returns jsonb
language plpgsql set search_path = app, pg_catalog as $$
declare _r jsonb; _h text; _prev jsonb; _rol text;
begin
  _p := coalesce(_p, '{}'::jsonb);
  if jsonb_typeof(_p) <> 'object' then _p := '{}'::jsonb; end if;

  -- LECTURAS
  case _accion
    when 'getBootstrap' then return app.l_get_bootstrap(_p);
    when 'getInicio' then return app.l_get_inicio(_p);
    when 'getReporte' then return app.l_get_reporte(_p);
    when 'getProductos' then return app.l_get_productos(_p);
    when 'getClientes' then return app.l_get_clientes(_p);
    when 'getProveedores' then return app.l_get_proveedores(_p);
    when 'getVentasHoy' then return app.l_get_ventas_hoy(_p);
    when 'getVentas' then return app.l_get_ventas(_p);
    when 'getCompras' then return app.l_get_compras(_p);
    when 'getGanancia' then return app.l_get_ganancia(_p);
    when 'getDeudaContactos' then return app.l_get_deuda_contactos(_p);
    when 'getHistorialContacto' then return app.l_get_historial_contacto(_p);
    when 'getDevoluciones' then return app.l_get_devoluciones(_p);
    when 'getOperadores' then return app.l_get_operadores(_p);
    when 'getAuditoria' then return app.l_get_auditoria(_p);
    when 'getStock' then return app.l_get_stock(_p);
    when 'getSesion' then
      select jsonb_build_object('nombre', f.nombre, 'rol', f.rol) into _r from app.perfiles f where f.user_id = _uid;
      return coalesce(_r, jsonb_build_object('nombre', coalesce(_operador, ''), 'rol', 'operador'));
    when 'listarUsuarios' then
      select rol into _rol from app.perfiles where user_id = _uid;
      if _rol is distinct from 'admin' then raise exception 'Solo administradores'; end if;
      return (select coalesce(jsonb_agg(jsonb_build_object('nombre', f.nombre, 'rol', f.rol, 'activo', f.activo) order by f.creado, f.nombre), '[]'::jsonb)
              from app.perfiles f);
    else null;
  end case;

  if _accion = 'guardarOperadores' then
    raise exception 'Los usuarios se administran desde el panel de Supabase';
  end if;

  if _accion is null or not (_accion = any (array[
    'agregarProducto','editarProducto','registrarPedido','editarPedido','registrarCompra','registrarPagoCliente',
    'registrarPagoProveedor','editarCompraGrupo','eliminarCompraGrupo','eliminarPedido','editarPagoCliente',
    'eliminarPagoCliente','editarPagoProveedor','eliminarPagoProveedor','editarDevolucion','eliminarDevolucion',
    'renombrarProducto','renombrarCliente','renombrarProveedor','ajustarStock','agregarCliente','editarCliente',
    'eliminarCliente','agregarProveedor','editarProveedor','eliminarProveedor','registrarDevolucion',
    'resolverDevolucion','fusionarContactos','activarUsuario'])) then
    raise exception 'Acción no reconocida: %', _accion;
  end if;

  if _accion = 'activarUsuario' then
    select rol into _rol from app.perfiles where user_id = _uid;
    if _rol is distinct from 'admin' then raise exception 'Solo administradores'; end if;
  end if;

  -- ESCRITURAS: serializadas (reemplaza al LockService)
  perform pg_advisory_xact_lock(7001);

  -- anti doble toque: misma accion+datos del mismo usuario en 20 s devuelve el resultado anterior
  _h := md5(_accion || _p::text);
  select a.resultado into _prev from app.auditoria a
   where a.user_id = _uid and a.huella = _h and a.ts > clock_timestamp() - interval '20 seconds'
   order by a.ts desc limit 1;
  if found then return _prev; end if;

  case _accion
    when 'agregarProducto' then _r := app.e_agregar_producto(_p, _operador);
    when 'editarProducto' then _r := app.e_editar_producto(_p, _operador);
    when 'registrarPedido' then _r := app.e_registrar_pedido(_p, _operador);
    when 'editarPedido' then _r := app.e_editar_pedido(_p, _operador);
    when 'registrarCompra' then _r := app.e_registrar_compra(_p, _operador);
    when 'registrarPagoCliente' then _r := app.e_registrar_pago_cliente(_p, _operador);
    when 'registrarPagoProveedor' then _r := app.e_registrar_pago_proveedor(_p, _operador);
    when 'editarCompraGrupo' then _r := app.e_editar_compra_grupo(_p, _operador);
    when 'eliminarCompraGrupo' then _r := app.e_eliminar_compra_grupo(_p, _operador);
    when 'eliminarPedido' then _r := app.e_eliminar_pedido(_p, _operador);
    when 'editarPagoCliente' then _r := app.e_editar_pago_cliente(_p, _operador);
    when 'eliminarPagoCliente' then _r := app.e_eliminar_pago_cliente(_p, _operador);
    when 'editarPagoProveedor' then _r := app.e_editar_pago_proveedor(_p, _operador);
    when 'eliminarPagoProveedor' then _r := app.e_eliminar_pago_proveedor(_p, _operador);
    when 'editarDevolucion' then _r := app.e_editar_devolucion(_p, _operador);
    when 'eliminarDevolucion' then _r := app.e_eliminar_devolucion(_p, _operador);
    when 'renombrarProducto' then _r := app.e_renombrar_producto(_p, _operador);
    when 'renombrarCliente' then _r := app.e_renombrar_cliente(_p, _operador);
    when 'renombrarProveedor' then _r := app.e_renombrar_proveedor(_p, _operador);
    when 'ajustarStock' then _r := app.e_ajustar_stock(_p, _operador);
    when 'agregarCliente' then _r := app.e_agregar_cliente(_p, _operador);
    when 'editarCliente' then _r := app.e_editar_cliente(_p, _operador);
    when 'eliminarCliente' then _r := app.e_eliminar_cliente(_p, _operador);
    when 'agregarProveedor' then _r := app.e_agregar_proveedor(_p, _operador);
    when 'editarProveedor' then _r := app.e_editar_proveedor(_p, _operador);
    when 'eliminarProveedor' then _r := app.e_eliminar_proveedor(_p, _operador);
    when 'registrarDevolucion' then _r := app.e_registrar_devolucion(_p, _operador);
    when 'resolverDevolucion' then _r := app.e_resolver_devolucion(_p, _operador);
    when 'fusionarContactos' then _r := app.e_fusionar_contactos(_p, _operador);
    when 'activarUsuario' then
      if _p->>'activo' is null then raise exception 'Falta el campo activo'; end if;
      if (_p->>'activo')::boolean is not true and exists (select 1 from app.perfiles f where f.user_id = _uid and app.norm(f.nombre) = app.norm(_p->>'nombre')) then
        raise exception 'No podés desactivarte a vos mismo';
      end if;
      update app.perfiles f set activo = (_p->>'activo')::boolean where app.norm(f.nombre) = app.norm(_p->>'nombre');
      if not found then raise exception 'Usuario no encontrado: %', _p->>'nombre'; end if;
      _r := jsonb_build_object('mensaje', 'Usuario ' || (_p->>'nombre') || ' ' || case when (_p->>'activo')::boolean then 'activado' else 'desactivado' end);
  end case;

  insert into app.auditoria (accion, detalle, operador, user_id, huella, resultado)
  values (_accion, app.detalle_auditoria(_accion, _p, _r), coalesce(_operador, ''), _uid, _h, _r);
  return _r;
end $$;

-- Unica puerta de entrada para el frontend
create or replace function public.api(accion text, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare v_uid uuid := auth.uid(); v_nombre text;
begin
  if v_uid is null then raise exception 'No autorizado'; end if;
  select f.nombre into v_nombre from app.perfiles f where f.user_id = v_uid and f.activo;
  if not found then raise exception 'No autorizado'; end if;
  return app.ejecutar(accion, p, v_nombre, v_uid);
end $$;

revoke all on all functions in schema app from public, anon, authenticated;
revoke execute on function public.api(text, jsonb) from public, anon;
grant execute on function public.api(text, jsonb) to authenticated;
