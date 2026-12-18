# Administrar usuarios (guía para el dueño)

Cada operador tiene su propio usuario y contraseña. Los usuarios se manejan desde el panel de Supabase (supabase.com, entrando con tu cuenta, en el proyecto de la app).

## Paso obligatorio de seguridad (una sola vez)

En el panel: **Authentication → Sign In / Providers** y **desactivá "Allow new users to sign up"**.

Por qué: si queda activado, cualquier persona que conozca la dirección de la app podría crearse un usuario por su cuenta. Desactivado, solo vos podés crear usuarios.

Si no encontrás el nombre exacto, buscá en esa sección la opción que habilita el registro de usuarios nuevos y apagala.

## Crear un usuario para un operador

1. En el panel andá a **Authentication → Users**.
2. Tocá **Add user** y elegí **Create new user**.
3. En el email poné `nombre@quesos.invalid`. Por ejemplo: `silvana@quesos.invalid`. (No es un mail real y no recibe nada; es solo una forma de identificar al usuario. Usá siempre `@quesos.invalid`.)
4. Elegí una contraseña (la elegís vos) y pasásela al operador.
5. Tildá **"Auto Confirm User"** (confirmar el usuario automáticamente). Si no lo tildás, no va a poder entrar.
6. Confirmá la creación.

## Cómo entra el operador

En la app escribe **solo el nombre** (`silvana`, sin `@quesos.invalid`) y su contraseña.

## Importante: los usuarios nuevos quedan INACTIVOS

Todo usuario nuevo queda **inactivo** y no puede usar la app hasta que un administrador lo active. Un admin lo activa (y lo desactiva cuando haga falta) desde la app: **Tu sesión → sección Usuarios** (solo la ve el administrador), con el botón Activo/Inactivo de cada persona. No se puede desactivar a uno mismo.

El **primer administrador** lo activa el técnico, porque todavía no hay nadie que pueda hacerlo. Después, los admins activan al resto.

SQL del primer administrador (lo corre el técnico en el SQL Editor de Supabase; cambiar `nombre`):

```sql
update app.perfiles set rol='admin', activo=true where user_id = (select id from auth.users where email = 'nombre@quesos.invalid');
```

## Contraseña olvidada

El botón de "Reset password" / "Enviar mail de recuperación" **no sirve**: el dominio `quesos.invalid` no recibe mails.

Lo que sí sirve: en **Authentication → Users**, buscá al usuario, abrí sus opciones y usá la opción de **editar/actualizar el usuario** (Update user) para **poner una contraseña nueva**. Después pasásela al operador. Si no ves esa opción en tu versión del panel, buscá en la ficha del usuario cualquier opción para cambiar la contraseña manualmente.

## Desactivar a alguien que se va

Dos formas (conviene la primera, y si querés cortar del todo, también la segunda):

1. **Desactivarlo desde la app** (un admin, en la gestión de usuarios): deja de poder usar la app pero conserva su historial (sus ventas siguen figurando a su nombre).
2. **Bloquear o eliminar el usuario en el panel** (Authentication → Users): impide que pueda iniciar sesión. Eliminarlo es definitivo; si dudás, mejor solo desactivarlo.

Si además querés estar seguro, cambiale la contraseña antes.
