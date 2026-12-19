# Cómo se usa la app

La app anota qué pantallas y ventanas se abren y qué se toca, con fecha, operador y si fue en celular o en PC. Se guarda en la tabla `app.uso` de Supabase (migración `15_uso.sql`). El código está en `js/uso.js`.

**Qué no se guarda nunca:** nombres de clientes o proveedores, montos, lo que se escribe en los campos ni los textos de la pantalla. De cada toque queda solo un nombre técnico del control, por ejemplo `guardarVenta`, `v-cliente` o `irASidebar:deudas`.

Los datos de más de 180 días se borran solos. Esta tabla no entra en el respaldo nocturno a Google Sheets.

## Cómo mirar los datos

En Supabase: **SQL Editor** → **New query** → pegá una consulta de abajo → **Run**. Todas miran los últimos 30 días; cambiá `30 days` para otro período.

### Qué pantallas se abren más

```sql
select pantalla, dispositivo, count(*) as veces
from app.uso
where tipo in ('pantalla', 'modal') and momento > now() - interval '30 days'
group by pantalla, dispositivo
order by veces desc;
```

### Qué se toca más en cada pantalla

```sql
select pantalla, control, count(*) as toques
from app.uso
where tipo = 'toque' and momento > now() - interval '30 days'
group by pantalla, control
order by pantalla, toques desc;
```

Para ver lo que **casi no se usa**, cambiá el final por `order by toques asc`.

### Celular o PC, por operador

```sql
select operador, dispositivo, count(*) as eventos, count(distinct momento::date) as dias_activos
from app.uso
where momento > now() - interval '30 days'
group by operador, dispositivo
order by operador, eventos desc;
```

### A qué hora se usa

```sql
select extract(hour from momento at time zone 'America/Montevideo') as hora, count(*) as eventos
from app.uso
where momento > now() - interval '30 days'
group by hora
order by hora;
```

### Cuánto tarda una venta

Desde que se abre Nueva venta hasta que se confirma, con la cantidad de toques en el medio.

```sql
with abre as (
  select user_id, momento as inicio,
         lead(momento) over (partition by user_id order by momento) as siguiente_apertura
  from app.uso
  where tipo = 'pantalla' and pantalla = 'venta' and momento > now() - interval '30 days'
),
ventas as (
  select a.user_id, a.inicio,
         (select min(u.momento) from app.uso u
           where u.user_id = a.user_id and u.control = 'guardarVenta'
             and u.momento > a.inicio
             and u.momento < coalesce(a.siguiente_apertura, a.inicio + interval '15 minutes')
             and u.momento < a.inicio + interval '15 minutes') as fin
  from abre a
)
select v.inicio::date as dia,
       count(*) as ventas,
       round(avg(extract(epoch from v.fin - v.inicio))) as segundos_promedio,
       round(avg((select count(*) from app.uso u
                   where u.user_id = v.user_id and u.tipo = 'toque'
                     and u.momento between v.inicio and v.fin))) as toques_promedio
from ventas v
where v.fin is not null
group by dia
order by dia desc;
```

## Qué significan los nombres

- **pantalla:** `inicio`, `venta`, `compra`, `deudas`, `productos`, `clientes`, `proveedores-mgt`, `stock`, `reportes`, `historial`, `devoluciones`. Las ventanas empiezan con `modal-` (por ejemplo `modal-confirmar`) y `menu` es el menú lateral.
- **control:** el id del campo o botón, o la función que dispara. En las pestañas y el menú va también la opción elegida, como `cambiarTab:semana` o `irASidebar:stock`. Los renglones repetidos se agrupan: `kg-0`, `kg-1`... quedan como `kg`.
