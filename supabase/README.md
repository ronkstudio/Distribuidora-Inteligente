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

## Funciones disponibles

| Función | Para | Qué hace |
|---|---|---|
| `crear_distribuidora(nombre, slug)` | Usuario nuevo | Crea la distribuidora y lo deja como dueño |
| `siguiente_numero_pedido(empresa)` | Equipo | Próximo número de pedido sin repetidos |
| `portal_mis_comercios()` | Comercio | A qué distribuidoras puede comprarle |
| `portal_catalogo(empresa, cliente)` | Comercio | Productos con sus precios y "disponible" sí/no |
| `portal_pedidos(empresa, cliente)` | Comercio | Sus pedidos con ítems y total |
| `portal_saldo(empresa, cliente)` | Comercio | Entregado menos cobrado |
| `portal_crear_pedido(empresa, cliente, items, notas)` | Comercio | Crea el pedido con precios calculados en el servidor |
| `portal_cancelar_pedido(empresa, cliente, pedido)` | Comercio | Cancela si todavía no fue confirmado |

## Pruebas

```
npm run test:db
```

Aplica el esquema en un Postgres embebido (PGlite) y comprueba 38 casos: que una distribuidora no ve, modifica, borra ni mueve datos de otra; que un comercio no ve costos, stock ni otros clientes; que los precios se calculan bien; que sin sesión no hay acceso.

## Cargar el esquema en el proyecto

1. En el panel de Supabase: **SQL Editor → New query**.
2. Pegar el contenido de `migrations/20261129000000_esquema_inicial.sql` y ejecutar.
3. En **Table Editor** tienen que aparecer las 15 tablas, todas con "RLS enabled".

## Lo que falta para conectar la app

- **Llaves:** en **Project Settings → API** están la URL del proyecto y la llave pública (`anon` / `publishable`). Esas dos van en la app y pueden ser públicas, porque la seguridad la ponen las políticas. La llave `service_role` / `secret` **nunca** va en la app ni en el repositorio.
- **Acceso:** activar el inicio de sesión por email (enlace mágico) en **Authentication → Providers**.
- **App:** reemplazar el repositorio local (`src/lib/data/repository.ts`) por uno que use Supabase, y agregar las pantallas de ingreso. El comercio entra por el enlace que le manda su distribuidora; el equipo, con su email.
