"use client";

import { useDb } from "@/lib/store/StoreProvider";
import { cx } from "./ui/primitives";

/** Logo de la distribuidora: imagen cargada en Configuración o monograma. */
export function Logo({ size = 32, className, inverted }: { size?: number; className?: string; inverted?: boolean }) {
  const { settings } = useDb();
  if (settings.logo) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={settings.logo} alt={settings.businessName} className={cx("shrink-0 rounded-md bg-white object-contain", className)} style={{ width: size, height: size }} />;
  }
  const initials = settings.businessName
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase())
    .join("");
  return (
    <span
      className={cx("flex shrink-0 items-center justify-center rounded-md font-semibold tracking-tight", inverted ? "bg-white text-navy" : "bg-navy text-white", className)}
      style={{ width: size, height: size, fontSize: size * 0.4 }}
      aria-hidden
    >
      {initials || "D"}
    </span>
  );
}
