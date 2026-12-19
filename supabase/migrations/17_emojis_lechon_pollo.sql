-- 17: se suman el lechón (🐖) y el pollo (🐔) a los emojis que puede elegir cada
-- operador. Van justo después de la oveja para que los bichos de campo queden juntos.
-- La lista tiene que seguir igual a EMOJIS_OPERADOR en js/core.js: si se cambia una,
-- hay que cambiar la otra. Misma función que en la 16, solo cambia el arreglo.

create or replace function app.emojis_permitidos() returns text[]
language sql immutable set search_path = app, pg_catalog as $$
  select array['🧀','🐄','🐐','🐑','🐖','🐔','🥛','🍕','🥖','🍷','🍇','🍯','🥐','😎','🤠','🤓','🦊','🐻',
               '🐼','🦁','🐯','🐸','🐶','🐱','🐧','🦉','⭐','🔥','⚽','🎸','🚀','🌵','🍀','👑']
$$;

revoke execute on function app.emojis_permitidos() from public, anon, authenticated;
