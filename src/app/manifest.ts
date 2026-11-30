import type { MetadataRoute } from "next";

export const dynamic = "force-static";

/** Permite instalar la app en el celular. Abre el portal: lo usan sobre todo los comercios. */
export default function manifest(): MetadataRoute.Manifest {
  const base = process.env.PAGES_BASE_PATH || "";
  return {
    name: "Pedidos · Distribuidora Inteligente",
    short_name: "Pedidos",
    description: "Pedí a tu distribuidora con tu lista de precios, seguí tus pedidos y tu saldo.",
    start_url: `${base}/portal/`,
    scope: `${base}/`,
    display: "standalone",
    background_color: "#f7f8fa",
    theme_color: "#0b1f3a",
    lang: "es-AR",
    icons: [
      { src: `${base}/icon.svg`, sizes: "any", type: "image/svg+xml", purpose: "any" },
      { src: `${base}/apple-icon.png`, sizes: "180x180", type: "image/png" },
    ],
  };
}
