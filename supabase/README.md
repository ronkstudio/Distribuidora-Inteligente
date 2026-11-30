# Base de datos en Supabase

Esquema para pasar de la demo (datos en el navegador) a la versión real: varias distribuidoras en la misma base, cada una aislada de las demás.

## Cómo está armado

| Quién | Qué puede hacer | Cómo se garantiza |
|---|---|---|
| **Equipo de una distribuidora** (dueño, administración, depósito, chofer) | Ver y modificar solo los datos de *su* distribuidora | Seguridad por fila (RLS) en todas las tablas: `private.is_member(company_id)` |
| **Dueño** | Además, sumar o quitar personas del equipo y editar los datos de la empresa | Políticas sobre `companies` y `company_members` |
| **Comercio** (comprador) | Ver el catálogo con *sus* precios, hacer y cancelar pedidos, ver su saldo | No lee tablas: usa las funciones `portal_*`, que verifican su acceso y no devuelven costos, stock exacto ni otros clientes |
| **Sin sesión** | Nada | Sin permisos sobre tablas ni funciones |

Además, las referencias entre tablas son compuestas (`company_id`, `id`): un pedido no puede apuntar a un cliente o producto de otra distribuidora aunque alguien lo intente a mano.

Los precios de los pedidos del portal se calculan en la base, con la lista de precios del cliente. El navegador del comercio solo manda qué productos y cuántos.

## Migraciones

Se aplican en orden (SQL Editor → New query → pegar y ejecutar). Todas ya están aplicadas en el proyecto.

| Archivo | Qué agrega |
|---|---|
| `20261129000000_esquema_inicial.sql` | Tablas, aislamiento por distribuidora (RLS) y funciones del portal |
| `20261130000000_conexion_app.sql` | Enlace propio por comercio, numeración de pedidos, `portal_tienda` |
| `20261201000000_equipo_y_permisos.sql` | Roles (dueño, administración, depósito, chofer) aplicados en la base, invitaciones por enlace, siempre al menos un dueño |
| `20261202000000_guardado_atomico.sql` | Versión por fila y `guardar_cambios`: cada acción se guarda entera o nada, y si otra persona cambió lo mismo se rechaza en vez de pisar |
| `20261203000000_archivos.sql` | Storage: fotos de productos (bucket público `productos`) y adjuntos de pedidos (bucket privado `adjuntos`), cada uno en la carpeta de su distribuidora |
| `20261204000000_portal_contacto.sql` | La tienda de cada comercio recibe dirección, responsable y horario de la distribuidora (ficha de Contacto) |
| `20261205000000_empezar_de_cero.sql` | `empezar_de_cero`: el dueño borra productos, clientes, pedidos e historial (por ejemplo los de muestra) y conserva equipo y configuración |
| `20261206000000_plataforma.sql` | Panel de la plataforma (`/plataforma`): administradores, estado y cuota de cada distribuidora, pagos cargados a mano. Todo en el esquema `private`, solo por funciones `plataforma_*` |
| `20261207000000_bloqueo_por_cuenta.sql` | Cuenta "suspendida" o "de baja": el equipo no lee ni guarda, no sube archivos y el portal no vende. Los datos quedan; al reactivarla vuelve todo |

## Funciones disponibles

| Función | Para | Qué hace |
|---|---|---|
| `crear_distribuidora(nombre, slug)` | Usuario con email | Crea la distribuidora y lo deja como dueño |
| `guardar_cambios(empresa, operaciones, versión)` | Equipo | Guarda todo lo de una acción en una transacción, con control de versiones y de rol |
| `equipo(empresa)` | Equipo | Miembros con email y rol |
| `invitar_miembro(empresa, email, rol)` | Dueño | Crea una invitación (enlace, 7 días, solo para ese email) |
| `ver_invitacion(token)` / `aceptar_invitacion(token)` | Invitado | Ver a qué lo invitan / sumarse al equipo |
| `cortar_acceso_portal(empresa, cliente, token nuevo)` | Administración | Enlace nuevo para el comercio y fuera los celulares que ya entraron |
| `empezar_de_cero(empresa)` | Dueño | Borra todos los datos de trabajo; vacía el contacto de ejemplo; la numeración de pedidos sigue |
| `portal_unirse(token)` | Comercio | Abre el enlace de su distribuidora |
| `portal_tienda(empresa, cliente)` | Comercio | Catálogo con sus precios, sus pedidos y cobros (sin costos ni stock exacto) |
| `portal_crear_pedido(...)` / `portal_cancelar_pedido(...)` | Comercio | Pedido con precios calculados en el servidor / cancelar si no fue confirmado |

## Qué puede modificar cada rol

Todos los miembros leen los datos de su distribuidora. Escritura:

| | Dueño | Administración | Depósito | Chofer |
|---|---|---|---|---|
| Productos, precios, listas, clientes | ✔ | ✔ | solo stock | — |
| Pedidos | ✔ | ✔ | estado → preparación / listo | estado → entregado |
| Cobros | ✔ | ✔ | — | registrar |
| Configuración | ✔ | ✔ | — | — |
| Equipo e invitaciones | ✔ | — | — | — |

## Pruebas

```
npm run test:db      # reglas de la base: aislamiento, portal, roles, invitaciones, guardado, archivos
npm run test:cloud   # la app guarda y vuelve a leer los datos de ejemplo sin perder nada
```

Ambas corren las migraciones reales en un Postgres embebido (PGlite).

## Pendiente del lado de Supabase

- **Emails:** el envío de emails que trae Supabase solo llega a miembros de la organización y con pocos envíos por hora. Para que se registren empleados u otras personas hay que configurar un SMTP propio en **Authentication → Emails → SMTP Settings**.
- La llave `service_role` / `secret` **nunca** va en la app ni en el repositorio.

## Panel de la plataforma

`/plataforma` es para quien ofrece el servicio, no para las distribuidoras. Muestra cada distribuidora con su estado (en prueba, activa, suspendida, de baja), cuota, pagos y números de uso (pedidos, clientes, última actividad); nunca sus productos, clientes ni pedidos.

Para sumar a alguien como administrador de la plataforma (desde el editor SQL):

```sql
insert into private.platform_admins (user_id)
select id from auth.users where email = 'su-email';
```

Una distribuidora **suspendida** o **de baja** queda bloqueada en la base: su equipo ve un aviso en lugar del panel y sus comercios ven que la tienda no recibe pedidos. No se borra nada: al pasarla a "activa" o "en prueba" vuelve todo como estaba.
