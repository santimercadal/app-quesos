-- 09: idempotencia por _idem (Contrato A); elimina ventana de 20 s por md5. activarUsuario/listarUsuarios delegan (08)
-- Despachador. Recibe operador y user_id ya resueltos (public.api los obtiene de la sesion).
create or replace function app.ejecutar(_accion text, _p jsonb, _operador text, _uid uuid) returns jsonb
language plpgsql set search_path = app, pg_catalog as $$
declare _r jsonb; _h text; _prev jsonb;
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
    when 'listarUsuarios' then return app.l_listar_usuarios(_uid);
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

  -- ESCRITURAS: serializadas (reemplaza al LockService)
  perform pg_advisory_xact_lock(7001);

  -- idempotencia (Contrato A): solo si el cliente manda _idem; sin _idem no se deduplica nada
  if _p ? '_idem' then
    _h := nullif(btrim(_p->>'_idem'), '');
    _p := _p - '_idem';
    if _h is not null then
      select a.resultado into _prev from app.auditoria a
       where a.huella = _h
         and ((_uid is not null and a.user_id = _uid) or (_uid is null and a.user_id is null and a.operador = coalesce(_operador, '')))
       order by a.ts desc limit 1;
      if found then return _prev; end if;
    end if;
  end if;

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
    when 'activarUsuario' then _r := app.e_activar_usuario(_p, _uid);
  end case;

  insert into app.auditoria (accion, detalle, operador, user_id, huella, resultado)
  values (_accion, app.detalle_auditoria(_accion, _p, _r), coalesce(_operador, ''), _uid, _h, _r);
  return _r;
end $$;


create unique index if not exists auditoria_idem_uq on app.auditoria (user_id, huella) where huella is not null and user_id is not null;
drop index if exists app.auditoria_huella_idx;
