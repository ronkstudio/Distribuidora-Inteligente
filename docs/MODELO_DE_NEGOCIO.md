# Modelo de negocio — propuesta

Documento de trabajo para decidir cómo convertir el MVP en un producto que se venda. Los precios y cifras son hipótesis para validar con clientes reales, no datos de mercado.

## 1. A quién le vendemos

**Cliente que paga:** distribuidoras y mayoristas pyme de consumo masivo (almacén, bebidas, limpieza, perfumería, golosinas) con:

- entre 30 y 500 comercios clientes (almacenes, kioscos, autoservicios, bares);
- de 1 a 20 personas entre oficina, depósito y reparto;
- pedidos que hoy llegan por WhatsApp, teléfono y fotos de listas escritas a mano;
- precios que cambian cada pocas semanas por la inflación.

**Usuario que no paga:** el comercio que compra. Usa el portal gratis. Cada distribuidora trae a sus propios clientes, así que el producto crece sin costo de adquisición del lado comprador.

## 2. Qué problema pagan por resolver

| Dolor diario | Cómo lo resuelve la app | Valor medible |
|---|---|---|
| Pedidos desordenados por WhatsApp, errores de carga | Carga por texto pegado con intérprete por reglas, revisión obligatoria, alertas (cantidad inusual, stock, precio) | Menos errores y devoluciones; minutos por pedido |
| Actualizar precios de cientos de productos | Aumento masivo por % (categoría, marca o todo) e importación desde la planilla del proveedor | Horas por actualización |
| No saber quién debe cuánto | Cuenta corriente, cobros, antigüedad de deuda, límite de crédito, saldo anterior en la hoja de reparto | Días de cobro (DSO), deuda incobrable |
| Armar pedidos y salir a repartir | Hoja de preparación consolidada, hoja de reparto por localidad, remitos | Errores de armado, tiempo de depósito |
| Clientes que dejan de pedir sin que nadie lo note | "Clientes para contactar" según su frecuencia de compra | Recompra, ventas recuperadas |
| Quedarse sin mercadería | Sugerencia de reposición en bultos, considerando lo comprometido | Quiebres de stock |

El argumento de venta principal no es "software de gestión" (hay muchos ERP), sino **dejar de perder tiempo y plata con los pedidos de WhatsApp, los precios y la cobranza**, con algo que se usa desde el primer día.

## 3. Planes propuestos (suscripción mensual)

Precios de referencia en dólares, cobrados en pesos al tipo de cambio del día o con actualización mensual.

| | **Inicial** | **Profesional** | **Distribuidora** |
|---|---|---|---|
| Precio de referencia | US$ 29/mes | US$ 59/mes | US$ 119/mes |
| Usuarios del panel | 1 | 3 | Ilimitados, con roles |
| Comercios en el portal | Hasta 60 | Ilimitados | Ilimitados |
| Pedidos, portal, remitos | ✓ | ✓ | ✓ |
| Listas de precios | 2 | Ilimitadas | Ilimitadas |
| Aumento masivo, costo + recargo, importación CSV de productos y clientes | ✓ | ✓ | ✓ |
| Lista de precios en PDF para clientes | ✓ | ✓ | ✓ |
| Cobranza y cuenta corriente | — | ✓ | ✓ |
| Preparación, zonas y hojas de reparto, reposición | — | ✓ | ✓ |
| Reportes de ventas y margen, clientes para contactar | — | ✓ | ✓ |
| Varios depósitos, preventistas | — | — | ✓ (próxima etapa) |

- **Prueba gratis de 14 días** con los datos propios: la importación CSV permite cargar el catálogo en minutos.
- **Puesta en marcha opcional** (pago único, ~US$ 100): carga de catálogo, clientes y listas, y una capacitación de una hora.
- **Sin comisión por pedido.** Cobrar por transacción desalienta a usar el portal, que es justamente lo que reduce el trabajo de la distribuidora.
- Descuento por pago anual (2 meses sin cargo).

## 4. Ingresos adicionales (después de validar el núcleo)

1. **Facturación electrónica (ARCA)** integrada al remito: el complemento más pedido en este rubro.
2. **WhatsApp Business API**: recibir pedidos y enviar confirmaciones automáticamente. Tiene costo por mensaje, así que se ofrece como complemento con su propio precio.
3. **App para preventistas y choferes** (toma de pedidos en la calle, cobro en la entrega, firma digital).
4. **Lectura de fotos de pedidos (OCR)** como complemento pago, con revisión humana obligatoria igual que hoy.

## 5. Costos y márgenes (estimación)

- Infraestructura (base de datos administrada + hosting) para los primeros 100 clientes: US$ 50–150/mes en total. El costo por cliente es bajo; el costo real es **soporte y puesta en marcha**.
- Con 100 distribuidoras a un promedio de US$ 50: ~US$ 5.000/mes de ingreso recurrente, con margen bruto superior al 85 %.
- El riesgo principal es la **rotación**: el producto tiene que volverse imprescindible en el circuito diario (pedidos + cobranza), no ser una herramienta "linda" que se abandona.

## 6. Cómo conseguir los primeros clientes

1. **Demo pública** (esta app) con un recorrido de 3 minutos, para mandar por WhatsApp a distribuidoras conocidas.
2. **10 clientes piloto** con precio fundador (50 % de por vida) a cambio de usarlo todos los días y dar feedback semanal.
3. **Canales del rubro:** cámaras de distribuidores, proveedores que quieren que sus distribuidoras tomen mejor los pedidos, contadores que atienden pymes del sector.
4. **Efecto red:** cada comercio que usa el portal conoce la herramienta; si compra a varias distribuidoras, pide que las otras también la usen.

## 7. Qué medir para saber si funciona

- % de pedidos que llegan por el portal (objetivo: más del 40 % a los 3 meses).
- Tiempo promedio de carga y revisión por pedido.
- Días de cobro (DSO) y deuda con más de 30 días, antes y después.
- Uso semanal: días por semana que la distribuidora entra al panel.
- Rotación mensual de clientes (objetivo: menos del 3 %).

## 8. Qué falta para cobrar (requisitos técnicos)

Lo que la demo deja preparado pero no tiene:

1. **Usuarios y autenticación reales** (Supabase Auth), con roles: dueño, administración, depósito, chofer.
2. **Base de datos compartida** (Supabase/Postgres): hoy cada navegador tiene su copia local. La interfaz `DataRepository` ya separa la persistencia del resto.
3. **Varias empresas en la misma instalación** (cada distribuidora ve solo sus datos), con reglas de seguridad por fila.
4. **Acceso de compradores** con enlace único o código por comercio, en lugar del selector de demostración.
5. **Copias de seguridad, términos de uso y política de privacidad.**
