#!/usr/bin/env python3
"""Migracion de la planilla (JSON exportados, una pestana por archivo) a Supabase.

Uso:  python migrar_desde_planilla.py <carpeta_json> <carpeta_salida_sql>

Este script NO contiene datos. Lee los JSON y escribe en la carpeta de salida
(que debe estar FUERA del repo: los archivos generados contienen datos de clientes):

  00_stage_ddl.sql      crea la tabla de paso app.migra_stage
  10_stage_NNN.sql      cargan los datos en forma compacta (ya limpios) en esa tabla
  99_migrar.sql         (sin datos) en UNA transaccion: vacia las tablas de datos,
                        inserta todo desde la tabla de paso, valida y borra la tabla de paso
  manifiesto.txt        md5 de cada parte (para verificar la carga: ver ultimo paso)

Orden de ejecucion: 00, todos los 10_*, verificar md5 (select k, part, md5(txt) from app.migra_stage),
y por ultimo 99. Es re-ejecutable: 99 vacia productos, clientes, proveedores, pedidos, pedido_items,
pagos_clientes, compras, compra_items, pagos_proveedores, devoluciones, ajustes_stock y auditoria
(no toca perfiles ni config).

Limpiezas que aplica: espacios (trim/colapsar), variantes de mayusculas unificadas a la forma mas usada,
fecha de pedidos/pagos = fecha del id, contactos faltantes dados de alta, stock redondeado a 3 decimales,
columna facturado ignorada. No elimina duplicados ni productos fuera de catalogo (los lista).

Seguridad:
- La carpeta de salida NO puede estar dentro del repo (la carpeta que contiene .git): el script
  sale con error. Al regenerar solo borra 10_stage_NNN.sql, 00_stage_ddl.sql, 99_migrar.sql y manifiesto.txt.
- Separador "|": el formato de carga usa "|" entre campos y saltos de linea entre filas. Si ALGUN valor
  de texto contiene "|", salto de linea/retorno o "$mig$", el script ABORTA con un mensaje que dice
  cual es el valor (se verifica cada valor antes de unir la linea). Se elige abortar y no escapar
  porque es lo unico que no puede alterar datos en silencio: se corrige el dato en la planilla y se reexporta.
- 99_migrar.sql, al comienzo de su transaccion, aborta si en app.auditoria hay alguna fila con
  user_id no nulo (ya hubo uso real de la app nueva: la migracion borraria datos reales). Para forzarlo
  conscientemente (por ejemplo en una base de pruebas) hay que generar con la variable de entorno
  MIGRAR_FORZAR=si: entonces el 99_migrar.sql lleva la linea explicita que desactiva esa guarda.
"""

import hashlib
import json
import os
import re
import sys
import unicodedata
from collections import OrderedDict
from decimal import ROUND_HALF_UP, Decimal

SEP = '|'
RESERVADOS = (SEP, '\n', '\r', '$mig$')


def J(partes):
    """Une los campos de una linea verificando CADA valor antes (aborta si trae un caracter reservado)."""
    out = []
    for v in partes:
        v = str(v)
        if any(c in v for c in RESERVADOS):
            raise SystemExit(
                'ABORTADO: un valor contiene un caracter reservado ("|", salto de linea o $mig$). '
                'Corregilo en la planilla y volve a exportar. Valor: ' + repr(v)[:80]
            )
        out.append(v)
    return SEP.join(out)


CHUNK = 14000  # caracteres por parte


def limpiar(t):
    if t is None:
        return ''
    t = unicodedata.normalize('NFC', str(t))
    return re.sub(r'[\s ]+', ' ', t).strip()


def norm(t):
    return limpiar(t).lower()


def txt(v):
    """Celdas numericas que son texto (celular, contacto, nota) -> texto limpio."""
    if v is None:
        return ''
    if isinstance(v, float) and v == int(v):
        v = int(v)
    return limpiar(v)


def num(v):
    """Numero como texto exacto (repr mas corto del float, sin notacion cientifica)."""
    if isinstance(v, bool):
        raise ValueError('bool')
    if isinstance(v, int):
        return str(v)
    if isinstance(v, float):
        if v == int(v) and abs(v) < 1e15:
            return str(int(v))
        return format(Decimal(repr(v)), 'f')
    if v is None or v == '':
        return '0'
    return format(Decimal(str(v).replace(',', '.')), 'f')


def r3(v):
    d = Decimal(repr(float(v))) if not isinstance(v, int) else Decimal(v)
    s = format(d.quantize(Decimal('0.001'), rounding=ROUND_HALF_UP), 'f')
    if '.' in s:
        s = s.rstrip('0').rstrip('.')
    return s or '0'


ID_RE = re.compile(r'^[A-Za-z]+-(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})(\d{2})-\d+$')


def id_fecha(i):
    m = ID_RE.match(i or '')
    return '-'.join(m.groups()[:3]) if m else None


def main():
    if len(sys.argv) != 3:
        print(__doc__)
        sys.exit(1)
    src, out = sys.argv[1], sys.argv[2]
    repo = os.path.dirname(os.path.abspath(__file__))
    while not os.path.exists(os.path.join(repo, '.git')) and os.path.dirname(repo) != repo:
        repo = os.path.dirname(repo)
    if not os.path.exists(os.path.join(repo, '.git')):
        repo = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    out_real = os.path.realpath(out)
    repo_real = os.path.normcase(os.path.realpath(repo))
    if os.path.normcase(out_real) == repo_real or os.path.normcase(out_real).startswith(repo_real + os.sep):
        raise SystemExit(
            f'ABORTADO: la carpeta de salida esta dentro del repo ({repo}). Usa una carpeta FUERA del repo.'
        )
    os.makedirs(out, exist_ok=True)

    def load(n):
        p = os.path.join(src, n + '.json')
        if not os.path.exists(p):
            return []
        with open(p, encoding='utf-8') as fh:
            return json.load(fh)

    Prod, Cli, Prov = load('Productos'), load('Clientes'), load('Proveedores')
    Ped, Ven, PagC = load('Pedidos'), load('Ventas'), load('Pagos_Clientes')
    Comp, PagP, Dev = load('Compras'), load('Pagos_Proveedores'), load('Devoluciones')
    Aju, Aud = load('Ajustes_Stock'), load('Auditoria')
    informe = []

    # ---------- nombres canonicos (forma mas usada por clave normalizada) ----------
    cnt = {'C': OrderedDict(), 'P': OrderedDict(), 'R': OrderedDict()}

    def uso(dom, v):
        v = limpiar(v)
        if not v:
            return
        d = cnt[dom].setdefault(norm(v), OrderedDict())
        d[v] = d.get(v, 0) + 1

    for r in Cli:
        uso('C', limpiar(r['nombre']) + ' ' + limpiar(r.get('apellido')))
    for r in Ped:
        uso('C', r['cliente'])
    for r in PagC:
        uso('C', r['cliente'])
    for r in Dev:
        uso('C' if r.get('tipo') == 'cliente' else 'P', r['contraparte'])
    for r in Prov:
        uso('P', r['nombre'])
    for r in Comp:
        uso('P', r['proveedor'])
    for r in PagP:
        uso('P', r['proveedor'])
    for r in Prod:
        uso('P', r.get('proveedor'))
    for r in Prod:
        uso('R', r['nombre'])
    for r in Ven:
        uso('R', r['producto'])
    for r in Comp:
        uso('R', r['producto_insumo'])
    for r in Aju:
        uso('R', r['producto'])
    for r in Dev:
        uso('R', r['producto'])

    canon = {}
    variantes = 0
    for dom, d in cnt.items():
        for k, forms in d.items():
            best = max(forms.items(), key=lambda kv: kv[1])[0]  # empate: la primera aparecida
            canon[(dom, k)] = best
            if len(forms) > 1:
                variantes += len(forms) - 1
                informe.append(f'variantes unificadas [{dom}]: {len(forms)} formas -> 1 ({sum(forms.values())} usos)')

    def cn(dom, v):
        v = limpiar(v)
        return canon[(dom, norm(v))] if v else ''

    # ---------- diccionarios para la carga compacta ----------
    dicts = {k: OrderedDict() for k in 'CPROAN'}

    def di(kind, v):
        v = limpiar(v) if kind != 'A' else v
        return str(dicts[kind].setdefault(v, len(dicts[kind])))

    tablas = OrderedDict()  # nombre -> lista de lineas

    # Clientes (hoja + faltantes)
    cl_rows, vistos = [], set()
    for r in Cli:
        nom, ape = limpiar(r['nombre']), limpiar(r.get('apellido'))
        full = limpiar(nom + ' ' + ape)
        c = canon[('C', norm(full))]
        if c != full:  # misma clave, distinta capitalizacion: respetar el corte nombre/apellido
            nom, ape = c[: len(nom)], c[len(nom) :].strip()
        vistos.add(norm(full))
        cl_rows.append([nom, ape, txt(r.get('celular'))])
    extra_cli = 0
    for k in cnt['C']:
        if k not in vistos:
            cl_rows.append([canon[('C', k)], '', ''])
            extra_cli += 1
    tablas['cli'] = [J(x) for x in cl_rows]

    # Proveedores
    pv_rows, vistos = [], set()
    for r in Prov:
        n = limpiar(r['nombre'])
        vistos.add(norm(n))
        pv_rows.append([canon[('P', norm(n))], txt(r.get('contacto'))])
    extra_prov = 0
    for k in cnt['P']:
        if k not in vistos:
            pv_rows.append([canon[('P', k)], ''])
            extra_prov += 1
    tablas['prov'] = [J(x) for x in pv_rows]

    # Productos (stock tal cual de la hoja, a 3 decimales)
    tablas['prod'] = [
        J(
            [
                cn('R', r['nombre']),
                r['unidad'],
                num(r['precio']),
                num(r['precio_costo']),
                cn('P', r.get('proveedor')),
                r3(r['stock']),
            ]
        )
        for r in Prod
    ]
    cat = {norm(r['nombre']) for r in Prod}
    fuera = sorted(
        {canon[('R', norm(r['producto_insumo']))] for r in Comp if norm(r['producto_insumo']) not in cat}
        | {canon[('R', norm(r['producto']))] for r in Ven if norm(r['producto']) not in cat}
    )

    # Pedidos
    ped_idx, fix_ped, lines = {}, [], []
    for i, r in enumerate(Ped):
        pid = r['pedido_id']
        ped_idx[pid] = i
        f = r['fecha']
        idf = id_fecha(pid)
        if idf and f != idf:
            fix_ped.append(pid)
            f = idf
        if idf and f == idf:
            f = ''
        lines.append(
            [
                pid,
                f,
                di('C', cn('C', r['cliente'])),
                r['forma_pago'],
                num(r['monto_pagado']),
                num(r['total']),
                limpiar(r['descripcion']),
                di('O', r['operador']),
            ]
        )
    tablas['ped'] = [J(x) for x in lines]

    tablas['ven'] = [
        J(
            [
                r['id'],
                str(ped_idx[r['pedido_id']]),
                di('R', cn('R', r['producto'])),
                num(r['cantidad']),
                num(r['precio_unitario']),
                num(r['subtotal']),
            ]
        )
        for r in Ven
    ]

    # Pagos clientes
    fix_pc, lines = [], []
    for r in PagC:
        f, idf = r['fecha'], id_fecha(r['id'])
        if idf and f != idf:
            fix_pc.append(r['id'])
            f = idf
        if idf and f == idf:
            f = ''
        lines.append(
            [
                r['id'],
                f,
                di('C', cn('C', r['cliente'])),
                num(r['monto']),
                di('N', txt(r.get('nota'))),
                di('O', r['operador']),
            ]
        )
    tablas['pc'] = [J(x) for x in lines]

    # Compras: una fila por item -> cabecera + items
    grupos = OrderedDict()
    for r in Comp:
        g = r.get('compra_id') or r['id']
        grupos.setdefault(g, []).append(r)
    cab, items, gidx, dif_comp = [], [], {}, 0
    for gi, (g, rs) in enumerate(grupos.items()):
        gidx[g] = gi
        p = rs[0]
        f = p['fecha']
        idf = id_fecha(g)
        if idf and f != idf:
            dif_comp += 1
        elif idf:
            f = ''
        cab.append(
            J(
                [
                    g,
                    f,
                    di('P', cn('P', p['proveedor'])),
                    p['forma_pago'],
                    num(sum(Decimal(num(x['monto_pagado'])) for x in rs)),
                    di('O', p['operador']),
                ]
            )
        )
        for x in rs:
            items.append(
                J(
                    [
                        x['id'],
                        str(gi),
                        di('R', cn('R', x['producto_insumo'])),
                        num(x['cantidad']),
                        num(x['costo_unitario']),
                        num(x['total']),
                    ]
                )
            )
    tablas['comp'], tablas['compi'] = cab, items

    # Pagos proveedores
    lines, fix_pp = [], []
    for r in PagP:
        f, idf = r['fecha'], id_fecha(r['id'])
        if idf and f != idf:
            fix_pp.append(r['id'])
            f = idf
        if idf and f == idf:
            f = ''
        lines.append(J([r['id'], f, di('P', cn('P', r['proveedor'])), num(r['monto']), di('O', r['operador'])]))
    tablas['pp'] = lines

    # Devoluciones (vacia hoy)
    lines = []
    for r in Dev:
        dom = 'C' if r['tipo'] == 'cliente' else 'P'
        lines.append(
            J(
                [
                    r['id'],
                    r['fecha'],
                    r['tipo'],
                    cn(dom, r['contraparte']),
                    limpiar(r.get('referencia_id')),
                    cn('R', r['producto']),
                    num(r['cantidad']),
                    num(r['monto']),
                    limpiar(r.get('motivo')),
                    r.get('resolucion') or 'pendiente',
                    limpiar(r.get('operador')),
                ]
            )
        )
    tablas['dev'] = lines

    # Ajustes de stock; timestamp tomado de la auditoria si hay el mismo numero de 'ajustarStock'
    aj_ts = [a['timestamp'] for a in Aud if a['accion'] == 'ajustarStock']
    usar_ts = len(aj_ts) == len(Aju)
    informe.append(f'ajustes_stock: timestamps desde auditoria = {usar_ts}')
    tablas['aju'] = [
        J(
            [
                r['fecha'],
                cn('R', r['producto']),
                r['modo'],
                r3(r['anterior']),
                r3(r['nueva']),
                limpiar(r.get('motivo')),
                limpiar(r.get('operador')),
                re.sub(r'\D', '', aj_ts[i]) if usar_ts else '',
            ]
        )
        for i, r in enumerate(Aju)
    ]

    # Auditoria (ts en hora de Montevideo)
    lines = []
    for a in Aud:
        ts = re.sub(r'\D', '', a['timestamp'])
        f = a['fecha']
        if f == a['timestamp'][:10]:
            f = ''
        lines.append(J([ts, f, di('A', a['accion']), limpiar(a['detalle']), di('O', a['operador'])]))
    tablas['aud'] = lines

    for nombre, ids in (
        ('pedidos', [r['pedido_id'] for r in Ped]),
        ('pagos_clientes', [r['id'] for r in PagC]),
        ('compras', list(grupos)),
        ('pagos_proveedores', [r['id'] for r in PagP]),
    ):
        for i in ids:
            if not ID_RE.match(i or ''):
                raise SystemExit(f'id con formato inesperado en {nombre}: {i!r}')
    # diccionarios
    tablas['dict'] = [J([k] + list(d.keys())) for k, d in dicts.items()]

    # ---------- escritura ----------
    for f in os.listdir(out):
        if re.fullmatch(r'10_stage_\d{3}\.sql|00_stage_ddl\.sql|99_migrar\.sql|manifiesto\.txt', f):
            os.remove(os.path.join(out, f))
    with open(os.path.join(out, '00_stage_ddl.sql'), 'w', encoding='utf-8') as fh:
        fh.write(
            'create table if not exists app.migra_stage '
            '(k text not null, part int not null, txt text not null, primary key (k, part));\n'
            'alter table app.migra_stage enable row level security;\ntruncate app.migra_stage;\n'
        )
    partes, manifest = [], []
    for k, ls in tablas.items():
        buf, n, size = [], 1, 0
        for linea in [*ls, None]:
            if linea is None or (size + len(linea) > CHUNK and buf):
                partes.append((k, n, '\n'.join(buf)))
                buf, size, n = [], 0, n + 1
            if linea is not None:
                buf.append(linea)
                size += len(linea) + 1
    i = 0
    cur, curs = [], 0
    files = []
    for k, n, t in partes:
        stmt = f"insert into app.migra_stage values ('{k}',{n},$mig${t}$mig$);\n"
        manifest.append(f'{k} {n} {hashlib.md5(t.encode("utf-8")).hexdigest()}')
        if curs + len(stmt) > 30000 and cur:
            files.append(''.join(cur))
            cur, curs = [], 0
        cur.append(stmt)
        curs += len(stmt)
    if cur:
        files.append(''.join(cur))
    for j, c in enumerate(files, 1):
        with open(os.path.join(out, f'10_stage_{j:03d}.sql'), 'w', encoding='utf-8') as fh:
            fh.write(c)
    with open(os.path.join(out, 'manifiesto.txt'), 'w', encoding='utf-8') as fh:
        fh.write('\n'.join(manifest) + '\n')
    forzar = (
        "select set_config('app.migrar_forzar', 'si', true);  -- FORZADO conscientemente (MIGRAR_FORZAR=si)"
        if os.environ.get('MIGRAR_FORZAR') == 'si'
        else '-- (guarda de uso real activa)'
    )
    with open(os.path.join(out, '99_migrar.sql'), 'w', encoding='utf-8') as fh:
        fh.write(SQL_MIGRAR.replace('-- @FORZAR@', forzar))

    print(
        f'filas hoja: productos={len(Prod)} clientes={len(Cli)} proveedores={len(Prov)} pedidos={len(Ped)} '
        f'ventas={len(Ven)} pagos_clientes={len(PagC)} compras(lineas)={len(Comp)} '
        f'compras(cabeceras)={len(grupos)} pagos_proveedores={len(PagP)} devoluciones={len(Dev)} '
        f'ajustes={len(Aju)} auditoria={len(Aud)}'
    )
    print(f'clientes agregados por uso: {extra_cli} | proveedores agregados por uso: {extra_prov}')
    print(f'variantes de nombre unificadas: {variantes}')
    print(
        f'fechas corregidas: pedidos={fix_ped} pagos_clientes={fix_pc} pagos_proveedores={fix_pp} '
        f'| compras con fecha distinta al id (no tocadas)={dif_comp}'
    )
    print('productos fuera de catalogo:', fuera)
    for linea in informe:
        print(linea)
    print(f'partes: {len(partes)}, archivos de carga: {len(files)}, bytes payload: {sum(len(t) for _, _, t in partes)}')


SQL_MIGRAR = r"""-- Migracion desde la planilla. Sin datos: lee app.migra_stage. Una sola transaccion, re-ejecutable.
begin;

-- @FORZAR@
do $g$
begin
  if coalesce(current_setting('app.migrar_forzar', true), '') <> 'si'
     and exists (select 1 from app.auditoria where user_id is not null) then
    raise exception 'La base ya tiene movimientos de la app nueva: la migración borraría datos reales. Abortado.';
  end if;
end
$g$;

create temp table _txt on commit drop as
  select k, string_agg(txt, E'\n' order by part) as t from app.migra_stage group by k;
create temp table _dict on commit drop as
  select split_part(l, '|', 1) as kind, (u.o - 2)::int as idx, u.v as val
  from string_to_table((select t from _txt where k = 'dict'), E'\n') as l,
       lateral unnest(string_to_array(l, '|')) with ordinality as u(v, o) where u.o > 1;

create or replace function pg_temp.dv(kind text, i text) returns text language sql stable as
  $$ select val from _dict where _dict.kind = $1 and idx = $2::int $$;
create or replace function pg_temp.mont(id text) returns timestamptz language sql immutable as
  $$ select regexp_replace(id, '^.*-(\d{4})(\d\d)(\d\d)-(\d\d)(\d\d)(\d\d)-.*$', '\1-\2-\3 \4:\5:\6')::timestamp at time zone 'America/Montevideo' $$;
create or replace function pg_temp.fecha_id(id text) returns date language sql immutable as
  $$ select regexp_replace(id, '^.*-(\d{4})(\d\d)(\d\d)-.*$', '\1-\2-\3')::date $$;
create temp table _f on commit drop as
  select t.k, o::int as n, string_to_array(l, '|') as f
  from _txt t, lateral string_to_table(t.t, E'\n') with ordinality as s(l, o) where t.k <> 'dict' and l <> '';

truncate app.productos, app.clientes, app.proveedores, app.pedidos, app.pedido_items, app.pagos_clientes,
         app.compras, app.compra_items, app.pagos_proveedores, app.devoluciones, app.ajustes_stock, app.auditoria
  restart identity cascade;

insert into app.clientes (nombre, apellido, celular, creado)
  select f[1], f[2], f[3], clock_timestamp() + n * interval '1 microsecond' from _f where k = 'cli' order by n;
insert into app.proveedores (nombre, contacto, creado)
  select f[1], f[2], clock_timestamp() + n * interval '1 microsecond' from _f where k = 'prov' order by n;
insert into app.productos (nombre, unidad, precio, precio_costo, proveedor, stock, creado)
  select f[1], f[2], f[3]::numeric, f[4]::numeric, f[5], f[6]::numeric, clock_timestamp() + n * interval '1 microsecond' from _f where k = 'prod' order by n;

insert into app.pedidos (pedido_id, fecha, cliente, forma_pago, monto_pagado, total, descripcion, operador, creado)
  select f[1], coalesce(nullif(f[2], '')::date, pg_temp.fecha_id(f[1])), pg_temp.dv('C', f[3]), f[4], f[5]::numeric, f[6]::numeric,
         f[7], pg_temp.dv('O', f[8]), pg_temp.mont(f[1]) + n * interval '1 microsecond'
  from _f where k = 'ped' order by n;
insert into app.pedido_items (id, pedido_id, producto, cantidad, precio_unitario, subtotal, orden)
  select v.f[1], p.f[1], pg_temp.dv('R', v.f[3]), v.f[4]::numeric, v.f[5]::numeric, v.f[6]::numeric,
         row_number() over (partition by v.f[2] order by v.n)::int - 1
  from _f v join _f p on p.k = 'ped' and p.n = v.f[2]::int + 1
  where v.k = 'ven' order by v.n;

insert into app.pagos_clientes (id, fecha, cliente, monto, nota, operador, creado)
  select f[1], coalesce(nullif(f[2], '')::date, pg_temp.fecha_id(f[1])), pg_temp.dv('C', f[3]), f[4]::numeric,
         pg_temp.dv('N', f[5]), pg_temp.dv('O', f[6]), pg_temp.mont(f[1]) + n * interval '1 microsecond'
  from _f where k = 'pc' order by n;

insert into app.compras (compra_id, fecha, proveedor, forma_pago, monto_pagado, operador, creado)
  select f[1], coalesce(nullif(f[2], '')::date, pg_temp.fecha_id(f[1])), pg_temp.dv('P', f[3]), f[4], f[5]::numeric,
         pg_temp.dv('O', f[6]), pg_temp.mont(f[1]) + n * interval '1 microsecond'
  from _f where k = 'comp' order by n;
insert into app.compra_items (id, compra_id, producto, cantidad, costo_unitario, total, orden)
  select i.f[1], c.f[1], pg_temp.dv('R', i.f[3]), i.f[4]::numeric, i.f[5]::numeric, i.f[6]::numeric,
         row_number() over (partition by i.f[2] order by i.n)::int - 1
  from _f i join _f c on c.k = 'comp' and c.n = i.f[2]::int + 1
  where i.k = 'compi' order by i.n;

insert into app.pagos_proveedores (id, fecha, proveedor, monto, operador, creado)
  select f[1], coalesce(nullif(f[2], '')::date, pg_temp.fecha_id(f[1])), pg_temp.dv('P', f[3]), f[4]::numeric,
         pg_temp.dv('O', f[5]), pg_temp.mont(f[1]) + n * interval '1 microsecond'
  from _f where k = 'pp' order by n;

insert into app.devoluciones (id, fecha, tipo, contraparte, referencia_id, producto, cantidad, monto, motivo, resolucion, operador, creado)
  select f[1], f[2]::date, f[3], f[4], f[5], f[6], f[7]::numeric, f[8]::numeric, f[9], f[10], f[11],
         pg_temp.mont(f[1]) + n * interval '1 microsecond'
  from _f where k = 'dev' order by n;

insert into app.ajustes_stock (fecha, producto, modo, anterior, nueva, motivo, operador, creado)
  select f[1]::date, f[2], f[3], f[4]::numeric, f[5]::numeric, f[6], f[7],
         case when f[8] <> '' then to_timestamp(f[8], 'YYYYMMDDHH24MISS')::timestamp at time zone 'America/Montevideo'
              else f[1]::date::timestamp at time zone 'America/Montevideo' + n * interval '1 second' end
  from _f where k = 'aju' order by n;

insert into app.auditoria (ts, fecha, accion, detalle, operador)
  select to_timestamp(f[1], 'YYYYMMDDHH24MISS')::timestamp at time zone 'America/Montevideo',
         coalesce(nullif(f[2], '')::date, to_timestamp(f[1], 'YYYYMMDDHH24MISS')::date),
         pg_temp.dv('A', f[3]), f[4], pg_temp.dv('O', f[5])
  from _f where k = 'aud' order by n;

drop table app.migra_stage;
commit;
"""  # noqa: E501

if __name__ == '__main__':
    main()
