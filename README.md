# Distribuidora Central — MVP de gestión de pedidos

Plataforma web para distribuidoras y mayoristas: convierte pedidos desordenados (WhatsApp, texto, fotos, teléfono) en órdenes estructuradas, y suma un portal para que los comercios compren directo.

> **Versión de demostración.** Datos ficticios, guardados en el navegador (localStorage). No hay autenticación real: el acceso al panel y al portal es de demostración.

## Ver la demo online

<https://ronkstudio.github.io/Distribuidora-Inteligente/>

Se publica sola en GitHub Pages con cada push a `main` (workflow `.github/workflows/pages.yml`). Cada navegador tiene sus propios datos de demostración: lo que cargás en tu celular no aparece en otra computadora.

## Modelo de negocio

Propuesta de público, planes, precios de referencia, costos y métricas en [docs/MODELO_DE_NEGOCIO.md](docs/MODELO_DE_NEGOCIO.md).

## Cómo ejecutarlo

Requisito: **Node.js 22 o superior** (la versión LTS actual). Descargalo de <https://nodejs.org> e instalalo. El script `test:domain` ejecuta TypeScript directamente con Node, por eso necesita una versión reciente.

> Nota: el proyecto se desarrolló y probó con Node 26. La carpeta `.claude/` (configuración local de vista previa) no se incluye en el repositorio.

```bash
npm install
npm run dev
```

Abrí <http://localhost:3000>. Desde ahí elegís **Panel de administración** o **Portal de compradores**.

Otros comandos:

| Comando | Qué hace |
|---|---|
| `npm run build` | Genera el sitio estático en `out/` (el que se publica en GitHub Pages) |
| `npm run typecheck` | Chequeo de tipos TypeScript |
| `npm run test:domain` | Pruebas automáticas de la lógica de negocio (stock, precios, intérprete, reglas, operaciones en lote, preparación, reparto, reposición, CSV) |

Para volver a los datos iniciales: **Configuración → Restaurar datos demo**.

## Qué incluye

**Panel de administración** (`/admin`)
- **Dashboard**: indicadores del día, gráfico de 7 días, últimos pedidos, alertas (stock, pedidos para revisar) y accesos rápidos.
- **Pedidos**: tabla con filtros (estado, cliente, fecha, medio, número), búsqueda y orden. Selección múltiple para cambiar estados en lote (con los mismos efectos de stock y confirmaciones que uno por uno) e imprimir documentos; exportación a CSV de lo filtrado. El detalle permite editar productos, cantidades y precios, aplicar descuentos, cambiar estados, reservar o liberar stock, sumar notas y adjuntos, y ver el historial de cambios.
- **Cargar pedido**: carga **manual**, **texto pegado** (intérprete local por reglas) y **foto/archivo** (vista previa sin OCR). Los tres caminos terminan en la misma revisión y en **“Revisar y crear pedido”**.
- **Productos**: alta, edición, desactivación y baja; presentaciones con equivalencias (unidad, caja x12, pack x6), foto opcional e historial de precios.
- **Clientes**: ficha, perfil con métricas (total, promedio, frecuencia, productos habituales), historial y **Repetir pedido** con precios vigentes.
- **Inventario**: stock físico, reservado y disponible; ingresos, egresos y ajustes; registro de movimientos. Pestaña **Reposición**: qué comprar y cuánto, en bultos, con costo estimado, CSV e impresión.
- **Listas de precios**: ajuste general por lista más precios propios por producto, asignación a clientes y comparación entre listas.
- **Historial**: todos los eventos con fecha y hora, con filtros.
- **Configuración**: datos y logo de la distribuidora, categorías, unidades, reglas de pedidos, exportación y restauración de datos.

**Documentos imprimibles** (`/imprimir`, para imprimir o guardar como PDF)
- **Remito** por pedido (con o sin precios), con firmas de entrega y recepción. Usa los precios y nombres guardados en el pedido.
- **Hoja de preparación**: consolida los productos de varios pedidos confirmados (los que no se revisaron quedan afuera y se avisa cuáles) por categoría, con casilla de control y aviso si el stock físico no alcanza.
- **Hoja de reparto**: pedidos confirmados, con las paradas agrupadas por localidad, con dirección, teléfono, bultos, importe y espacio para firma.
- **Sugerencia de reposición**: productos en el mínimo o por debajo, contando lo comprometido en pedidos abiertos sin reserva. Objetivo: el mayor entre 2 × mínimo y lo vendido en 30 días (pedidos confirmados en adelante), redondeado al bulto de compra.

**Portal de compradores** (`/portal`, o el enlace directo `/portal/tienda/?c=<id-cliente>`)
- Inicio con búsqueda, categorías, productos comprados antes y destacados; catálogo con el precio de **ese** cliente; carrito; confirmación con número de pedido; historial y **repetir pedido**.
- Diseñado primero para celular (navegación inferior y barra de carrito).
- Cada pedido del portal aparece en el panel como *Recibido* (o *Pendiente de revisión*, según la configuración).

## Reglas de negocio clave

- **Stock en unidades base.** Una “Caja x12” descuenta 12 unidades. El stock disponible es el stock físico menos lo reservado.
- **Ciclo de stock del pedido** (`none → reserved → deducted`):
  - pasar a *En preparación* reserva el stock (configurable; también se puede reservar a mano desde *Confirmado*);
  - *Entregado* lo descuenta definitivamente, **una sola vez**;
  - *Cancelado* libera la reserva, igual que volver a *Pendiente de revisión* o *Recibido*. Volver de *En preparación* a *Confirmado* la conserva;
  - editar un pedido reservado vuelve a calcular la reserva.
- **Precios congelados.** Cada ítem guarda el precio con el que se cargó. Cambiar una lista afecta solo a los pedidos nuevos; *Repetir pedido* usa la lista vigente.
- **Detección de errores por reglas** (no IA): cantidad cero, producto sin identificar, inactivo, agotado, stock insuficiente, cantidad inusual frente al promedio del cliente, línea duplicada, presentación incorrecta y precio distinto al de lista. Las advertencias avisan pero no bloquean; los errores sí bloquean la creación del pedido.
- **Nada se confirma automáticamente**: todo pedido pasa por la revisión del administrador.

## Arquitectura

**Stack:** Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS 4, Lucide y Recharts.

```
src/
  lib/
    domain/      types.ts (modelo = futuras tablas), constants.ts (estados, transiciones)
    services/    lógica de negocio pura, sin React:
                 orders, operations, inventory, pricing, validation, parser, catalog, stats, portal, audit
    data/        seed.ts (datos demo), repository.ts (persistencia)
    store/       StoreProvider (estado de React + persistencia)
    utils/       formato, ids, archivos
  components/    UI reutilizable (ui/), editor de ítems, buscador de productos, portal/
  app/           rutas: /admin/*, /portal/*, /imprimir (documentos)
  lib/routes.ts  rutas con identificadores como parámetros (?id=…), para poder publicar como sitio estático
scripts/domain-tests.ts   pruebas de la lógica
```

- **La lógica no depende de la interfaz.** Los servicios reciben la base y la modifican; el store hace `clonar → aplicar → guardar`. Todos los servicios registran sus cambios en el historial (`audit`).
- **Persistencia intercambiable.** La UI usa la interfaz `DataRepository`; hoy la implementa `LocalStorageRepository`. Para migrar a **Supabase**, cada colección de `Database` es una tabla (`products`, `orders`, `order_items`, `movements`, …) y se implementa un `SupabaseRepository`. Los servicios pueden pasar tal cual a funciones del servidor o RPC.
- **Portal acotado.** El portal solo consume `services/portal.ts → portalView(db, clientId)`, que devuelve el catálogo con el precio de ese cliente, disponibilidad aproximada (sin stock exacto ni costos) y únicamente sus pedidos. Con un backend, esa función pasa a ser un endpoint protegido por sesión.
- **Sincronización entre pestañas.** Si el portal y el panel están abiertos a la vez, se actualizan solos con el evento `storage`.
- **Puntos de extensión preparados, no simulados:** `parser.ts` puede reemplazarse por un servicio de IA que devuelva la misma estructura (`DraftItem[]`); `Order.channel` y `sourceText` sirven para una futura integración con WhatsApp; los adjuntos ya se guardan con el pedido, listos para sumar OCR.

## Limitaciones de esta versión

- Sin autenticación ni roles reales: el permiso para editar precios es un interruptor de demostración.
- Los datos viven en un solo navegador (unos 5 MB). Las imágenes se reducen automáticamente y los archivos que no son imágenes tienen un límite de 1,5 MB.
- Sin WhatsApp, OCR, IA, pagos, facturación ni integraciones externas.
- El intérprete de texto usa reglas: reconoce cantidades, cajas o packs, medidas (ml, L, g, kg) y nombres o sinónimos del catálogo. Lo ambiguo queda marcado *Revisar* y lo desconocido, *Pendiente de identificación*.

## Datos de demostración

“Distribuidora Central”: 42 productos en 8 categorías, 9 clientes (8 activos), 4 listas de precios y 24 pedidos repartidos en los 7 estados. Las fechas se calculan desde el día en que se abre la app. Incluye productos con stock bajo y agotados, y un pedido con una cantidad inusual. Las marcas son solo de ejemplo; precios, stock, CUIT y clientes son ficticios.
