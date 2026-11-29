/**
 * Rutas con identificadores. Se pasan como parámetros de consulta (?id=…) y no
 * como segmentos dinámicos para que la app se pueda publicar como sitio estático
 * (GitHub Pages): los datos viven en el navegador, así que los IDs no existen
 * al momento del build.
 */
export const orderHref = (id: string) => `/admin/pedidos/ver/?id=${encodeURIComponent(id)}`;
export const clientHref = (id: string) => `/admin/clientes/ver/?id=${encodeURIComponent(id)}`;

/** Ruta dentro del portal de un comercio: portalHref("c1", "/catalogo?cat=x"). */
export function portalHref(clientId: string, path = "") {
  const [p, q] = path.split("?");
  return `/portal/tienda${p}/?c=${encodeURIComponent(clientId)}${q ? `&${q}` : ""}`;
}
