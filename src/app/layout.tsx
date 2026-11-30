import type { Metadata, Viewport } from "next";
import "./globals.css";
import { Providers } from "./providers";

export const metadata: Metadata = {
  title: "Distribuidora Inteligente · Pedidos, precios y cobranza",
  description: "Gestión de pedidos, precios, stock, reparto y cobranza para distribuidoras y mayoristas, con portal de compras para sus clientes.",
  appleWebApp: { capable: true, title: "Pedidos", statusBarStyle: "default" },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#0b1f3a",
};

/**
 * Después de publicar una versión nueva, un navegador puede tener guardada la página
 * anterior, que pide archivos que ya no existen: quedaría cargando para siempre.
 * Si falla la carga de un archivo de la app, se recarga una vez pidiendo la página fresca.
 */
const RECOVER_STALE = `(function(){
  function recover(){
    try {
      var k = "dc-recarga", last = Number(sessionStorage.getItem(k) || 0);
      if (Date.now() - last < 30000) return;
      sessionStorage.setItem(k, String(Date.now()));
    } catch (e) {}
    var u = new URL(location.href);
    u.searchParams.set("v", String(Date.now()));
    location.replace(u.toString());
  }
  window.addEventListener("error", function(e){
    var t = e.target;
    var src = t && (t.src || t.href);
    if (src && String(src).indexOf("/_next/static/") !== -1) recover();
  }, true);
  window.addEventListener("unhandledrejection", function(e){
    var m = String((e.reason && (e.reason.message || e.reason.name)) || "");
    if (/ChunkLoadError|Loading chunk|Failed to load chunk|dynamically imported module/i.test(m)) recover();
  });
  // Red de seguridad: si a los 15 s la app no arrancó, se pide la página fresca.
  setTimeout(function(){ if (!window.__diListo && navigator.onLine) recover(); }, 15000);
})();`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="es-AR">
      <head>
        <script dangerouslySetInnerHTML={{ __html: RECOVER_STALE }} />
      </head>
      <body>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
