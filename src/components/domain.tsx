"use client";

import { Beer, Cookie, Droplets, Package, Snowflake, SprayCan, Sparkles, Milk, Wheat } from "lucide-react";
import { STATUS_LABEL, STATUS_TONE } from "@/lib/domain/constants";
import type { OrderStatus, Product } from "@/lib/domain/types";
import { available, stockLevel } from "@/lib/services/inventory";
import { fmtMoney, fmtNum, unitPlural } from "@/lib/utils/format";
import { Badge, cx } from "./ui/primitives";

export function StatusBadge({ status }: { status: OrderStatus }) {
  return (
    <Badge tone={STATUS_TONE[status]} dot>
      {STATUS_LABEL[status]}
    </Badge>
  );
}

export function StockBadge({ product }: { product: Product }) {
  const lvl = stockLevel(product);
  if (lvl === "agotado") return <Badge tone="red">Agotado</Badge>;
  if (lvl === "bajo") return <Badge tone="orange">Stock bajo</Badge>;
  return <Badge tone="green">Disponible</Badge>;
}

export function StockText({ product }: { product: Product }) {
  const a = available(product);
  return (
    <span className="tabular">
      {fmtNum(a)} <span className="text-ink-4">{unitPlural(a, product.baseUnit)}</span>
    </span>
  );
}

const CAT_STYLE: Record<string, { icon: React.ComponentType<{ className?: string }>; bg: string; fg: string }> = {
  cat_alm: { icon: Wheat, bg: "#fdf6e7", fg: "#9a6a12" },
  cat_beb: { icon: Beer, bg: "#eaf2ff", fg: "#2856b6" },
  cat_lim: { icon: SprayCan, bg: "#e9f8f4", fg: "#137a62" },
  cat_per: { icon: Sparkles, bg: "#f6eefc", fg: "#7a3bb0" },
  cat_lac: { icon: Milk, bg: "#eef5fb", fg: "#3a6788" },
  cat_con: { icon: Snowflake, bg: "#e8f6fb", fg: "#14708f" },
  cat_gal: { icon: Cookie, bg: "#fbefe9", fg: "#a04b22" },
  cat_des: { icon: Droplets, bg: "#f1f3f6", fg: "#4b5565" },
};

/** Miniatura del producto: foto cargada o un ícono por categoría (sin imágenes externas). */
export function ProductThumb({ product, size = 40, className }: { product: Pick<Product, "image" | "categoryId" | "name">; size?: number; className?: string }) {
  if (product.image) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={product.image} alt={product.name} width={size} height={size} className={cx("shrink-0 rounded-md border border-line object-cover", className)} style={{ width: size, height: size }} />;
  }
  const s = CAT_STYLE[product.categoryId] ?? { icon: Package, bg: "#f1f3f6", fg: "#4b5565" };
  const Icon = s.icon;
  return (
    <span className={cx("flex shrink-0 items-center justify-center rounded-md", className)} style={{ width: size, height: size, background: s.bg, color: s.fg }} aria-hidden>
      <Icon className={size >= 64 ? "h-8 w-8" : "h-[45%] w-[45%]"} />
    </span>
  );
}

export function Money({ value, className }: { value: number; className?: string }) {
  return <span className={cx("tabular", className)}>{fmtMoney(value)}</span>;
}
