-- 01_esquema: schema app, helpers de nombres, tablas, indices, triggers, perfiles, RLS
create extension if not exists pgcrypto with schema extensions;
create schema if not exists app;

create or replace function app.limpiar(t text) returns text
language sql immutable parallel safe set search_path = pg_catalog as $$
  select btrim(regexp_replace(normalize(t, NFC), '[\s ]+', ' ', 'g'))
$$;

create or replace function app.norm(t text) returns text
language sql immutable parallel safe set search_path = app, pg_catalog as $$
  select lower(app.limpiar(t))
$$;

create or replace function app.hoy() returns date
language sql stable set search_path = pg_catalog as $$
  select (now() at time zone 'America/Montevideo')::date
$$;

create table app.perfiles (
  user_id uuid primary key references auth.users on delete cascade,
  nombre text not null unique,
  rol text not null default 'operador' check (rol in ('admin','operador')),
  activo boolean not null default false,
  creado timestamptz not null default now()
);

create table app.productos (
  id bigint generated always as identity primary key,
  nombre text not null check (app.limpiar(nombre) <> ''),
  unidad text not null check (unidad in ('kg','unidad')),
  precio numeric(12,2) not null check (precio > 0),
  precio_costo numeric(12,2) not null default 0 check (precio_costo >= 0),
  proveedor text not null default '',
  stock numeric(14,3) not null default 0,
  creado timestamptz not null default clock_timestamp()
);
create unique index productos_nombre_uq on app.productos (app.norm(nombre));

create table app.clientes (
  id bigint generated always as identity primary key,
  nombre text not null check (app.limpiar(nombre) <> ''),
  apellido text not null default '',
  celular text not null default '',
  creado timestamptz not null default clock_timestamp()
);
create unique index clientes_nombre_uq on app.clientes (app.norm(nombre || ' ' || apellido));

create table app.proveedores (
  id bigint generated always as identity primary key,
  nombre text not null check (app.limpiar(nombre) <> ''),
  contacto text not null default '',
  creado timestamptz not null default clock_timestamp()
);
create unique index proveedores_nombre_uq on app.proveedores (app.norm(nombre));

create table app.pedidos (
  pedido_id text primary key,
  fecha date not null default app.hoy(),
  cliente text not null default '',
  forma_pago text not null check (forma_pago in ('efectivo','transferencia','crédito')),
  monto_pagado numeric(12,2) not null check (monto_pagado >= 0),
  total numeric(12,2) not null check (total > 0),
  descripcion text not null default '',
  operador text not null default '',
  creado timestamptz not null default clock_timestamp(),
  check (monto_pagado <= total)
);

create table app.pedido_items (
  id text primary key,
  pedido_id text not null references app.pedidos on delete cascade,
  producto text not null,
  cantidad numeric not null,
  precio_unitario numeric(12,2) not null,
  subtotal numeric(12,2) not null,
  orden int not null default 0
);

create table app.pagos_clientes (
  id text primary key,
  fecha date not null default app.hoy(),
  cliente text not null,
  monto numeric(12,2) not null check (monto > 0),
  nota text not null default '',
  operador text not null default '',
  creado timestamptz not null default clock_timestamp()
);

create table app.compras (
  compra_id text primary key,
  fecha date not null default app.hoy(),
  proveedor text not null,
  forma_pago text not null default 'efectivo',
  monto_pagado numeric(12,2) not null default 0 check (monto_pagado >= 0),
  operador text not null default '',
  creado timestamptz not null default clock_timestamp()
);

create table app.compra_items (
  id text primary key,
  compra_id text not null references app.compras on delete cascade,
  producto text not null,
  cantidad numeric not null,
  costo_unitario numeric not null default 0,
  total numeric(12,2) not null,
  orden int not null default 0
);

create table app.pagos_proveedores (
  id text primary key,
  fecha date not null default app.hoy(),
  proveedor text not null,
  monto numeric(12,2) not null check (monto > 0),
  operador text not null default '',
  creado timestamptz not null default clock_timestamp()
);

create table app.devoluciones (
  id text primary key,
  fecha date not null default app.hoy(),
  tipo text not null check (tipo in ('proveedor','cliente')),
  contraparte text not null,
  referencia_id text not null default '',
  producto text not null,
  cantidad numeric not null check (cantidad > 0),
  monto numeric(12,2) not null check (monto > 0),
  motivo text not null default '',
  resolucion text not null default 'pendiente' check (resolucion in ('pendiente','acreditado','devuelto_dinero')),
  operador text not null default '',
  creado timestamptz not null default clock_timestamp()
);

create table app.ajustes_stock (
  id bigint generated always as identity primary key,
  fecha date not null default app.hoy(),
  producto text not null,
  modo text not null check (modo in ('set','delta')),
  anterior numeric(14,3) not null,
  nueva numeric(14,3) not null,
  motivo text not null default '',
  operador text not null default '',
  creado timestamptz not null default clock_timestamp()
);

create table app.auditoria (
  id bigint generated always as identity primary key,
  ts timestamptz not null default clock_timestamp(),
  fecha date not null default app.hoy(),
  accion text,
  detalle text,
  operador text,
  user_id uuid,
  huella text,
  resultado jsonb
);

create table app.config (
  clave text primary key,
  valor text
);

-- indices
create index pedidos_fecha_idx on app.pedidos (fecha);
create index pedidos_cliente_idx on app.pedidos (app.norm(cliente));
create index pedido_items_pedido_idx on app.pedido_items (pedido_id);
create index pagos_clientes_fecha_idx on app.pagos_clientes (fecha);
create index pagos_clientes_cliente_idx on app.pagos_clientes (app.norm(cliente));
create index compras_fecha_idx on app.compras (fecha);
create index compras_proveedor_idx on app.compras (app.norm(proveedor));
create index compra_items_compra_idx on app.compra_items (compra_id);
create index pagos_proveedores_fecha_idx on app.pagos_proveedores (fecha);
create index pagos_proveedores_prov_idx on app.pagos_proveedores (app.norm(proveedor));
create index devoluciones_fecha_idx on app.devoluciones (fecha);
create index devoluciones_contraparte_idx on app.devoluciones (app.norm(contraparte));
create index auditoria_fecha_idx on app.auditoria (fecha);
create index auditoria_huella_idx on app.auditoria (user_id, huella, ts);

-- triggers de limpieza de nombres
create or replace function app.trg_limpiar() returns trigger
language plpgsql set search_path = app, pg_catalog as $$
declare c text; j jsonb;
begin
  j := to_jsonb(new);
  foreach c in array tg_argv loop
    if j->>c is not null then
      j := jsonb_set(j, array[c], to_jsonb(app.limpiar(j->>c)));
    end if;
  end loop;
  new := jsonb_populate_record(new, j);
  return new;
end $$;

create trigger limpiar_perfiles before insert or update on app.perfiles for each row execute function app.trg_limpiar('nombre');
create trigger limpiar_productos before insert or update on app.productos for each row execute function app.trg_limpiar('nombre','proveedor');
create trigger limpiar_clientes before insert or update on app.clientes for each row execute function app.trg_limpiar('nombre','apellido');
create trigger limpiar_proveedores before insert or update on app.proveedores for each row execute function app.trg_limpiar('nombre');
create trigger limpiar_pedidos before insert or update on app.pedidos for each row execute function app.trg_limpiar('cliente');
create trigger limpiar_pedido_items before insert or update on app.pedido_items for each row execute function app.trg_limpiar('producto');
create trigger limpiar_pagos_clientes before insert or update on app.pagos_clientes for each row execute function app.trg_limpiar('cliente');
create trigger limpiar_compras before insert or update on app.compras for each row execute function app.trg_limpiar('proveedor');
create trigger limpiar_compra_items before insert or update on app.compra_items for each row execute function app.trg_limpiar('producto');
create trigger limpiar_pagos_proveedores before insert or update on app.pagos_proveedores for each row execute function app.trg_limpiar('proveedor');
create trigger limpiar_devoluciones before insert or update on app.devoluciones for each row execute function app.trg_limpiar('contraparte','producto');
create trigger limpiar_ajustes_stock before insert or update on app.ajustes_stock for each row execute function app.trg_limpiar('producto');

-- perfil automatico al crearse un usuario de auth (queda inactivo hasta que un admin lo active)
create or replace function app.trg_nuevo_usuario() returns trigger
language plpgsql security definer set search_path = app, pg_catalog as $$
declare v_nombre text;
begin
  v_nombre := app.limpiar(coalesce(nullif(new.raw_user_meta_data->>'nombre',''),
                                   initcap(split_part(coalesce(new.email,''), '@', 1))));
  if v_nombre is null or v_nombre = '' then v_nombre := 'Usuario'; end if;
  begin
    insert into app.perfiles (user_id, nombre) values (new.id, v_nombre);
  exception when unique_violation then
    insert into app.perfiles (user_id, nombre) values (new.id, v_nombre || ' ' || left(new.id::text, 4));
  end;
  return new;
end $$;

create trigger on_auth_user_created after insert on auth.users
  for each row execute function app.trg_nuevo_usuario();

-- RLS sin politicas + revokes
alter table app.perfiles enable row level security;
alter table app.productos enable row level security;
alter table app.clientes enable row level security;
alter table app.proveedores enable row level security;
alter table app.pedidos enable row level security;
alter table app.pedido_items enable row level security;
alter table app.pagos_clientes enable row level security;
alter table app.compras enable row level security;
alter table app.compra_items enable row level security;
alter table app.pagos_proveedores enable row level security;
alter table app.devoluciones enable row level security;
alter table app.ajustes_stock enable row level security;
alter table app.auditoria enable row level security;
alter table app.config enable row level security;

revoke all on all tables in schema app from anon, authenticated, public;
revoke all on all sequences in schema app from anon, authenticated, public;
revoke usage on schema app from anon, authenticated, public;
alter default privileges in schema app revoke all on tables from anon, authenticated, public;
alter default privileges in schema app revoke all on sequences from anon, authenticated, public;
alter default privileges in schema app revoke all on functions from anon, authenticated, public;
