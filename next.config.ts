import type { NextConfig } from "next";

/**
 * La app es 100 % del lado del navegador (datos en localStorage), así que se
 * exporta como sitio estático. `PAGES_BASE_PATH` es el subdirectorio donde se
 * publica (en GitHub Pages: "/Distribuidora-Inteligente"); en local queda vacío.
 */
const basePath = process.env.PAGES_BASE_PATH || "";

const nextConfig: NextConfig = {
  output: "export",
  basePath,
  // Genera carpeta/index.html por ruta: GitHub Pages las sirve sin ambigüedad.
  trailingSlash: true,
  images: { unoptimized: true },
  // La app necesita su subdirectorio para armar enlaces absolutos (p. ej. el enlace de cada comercio).
  env: { NEXT_PUBLIC_BASE_PATH: basePath },
  reactStrictMode: true,
  devIndicators: false,
};

export default nextConfig;
