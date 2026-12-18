-- 07: respaldo solo para anon (lo llama el script de Google con la clave publicable); authenticated no lo necesita
revoke execute on function public.respaldo(text) from authenticated;
