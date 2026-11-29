"use client";

import { ArrowRight, Repeat, Search, Truck } from "lucide-react";
import { fmtDeadline, fmtDeliveryDay } from "@/lib/services/delivery";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { StatusBadge } from "@/components/domain";
import { ProductCard } from "@/components/portal/ProductCard";
import { usePortal } from "@/components/portal/PortalContext";
import { fmtDate, fmtMoney, orderCode } from "@/lib/utils/format";

export default function PortalHome() {
  const { view, link } = usePortal();
  const router = useRouter();
  const [q, setQ] = useState("");
  const first = view.client.contactName.split(" ")[0];
  const hour = new Date().getHours();
  const greet = hour < 12 ? "Buen día" : hour < 20 ? "Buenas tardes" : "Buenas noches";

  // Productos comprados anteriormente (por frecuencia) — solo de sus propios pedidos.
  const previous = useMemo(() => {
    const freq = new Map<string, number>();
    view.orders.filter((o) => o.status !== "cancelado").forEach((o) => o.items.forEach((i) => freq.set(i.productId, (freq.get(i.productId) ?? 0) + 1)));
    return [...freq.entries()]
      .sort((a, b) => b[1] - a[1])
      .map(([id]) => view.products.find((p) => p.id === id))
      .filter((p): p is NonNullable<typeof p> => !!p)
      .slice(0, 8);
  }, [view]);

  const featured = useMemo(() => view.products.filter((p) => p.availability === "disponible" && !previous.some((x) => x.id === p.id)).slice(0, 8), [view, previous]);
  const lastOrder = view.orders[0];

  return (
    <>
      <section className="rounded-2xl bg-navy px-5 py-6 text-white sm:px-8 sm:py-8">
        <p className="text-sm text-white/70">{view.client.name}</p>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight sm:text-3xl">
          {greet}, {first}
        </h1>
        <p className="mt-1 text-sm text-white/70">Armá tu pedido con tus precios de siempre. Lo revisamos y te avisamos cuando esté confirmado.</p>
        {view.delivery && (
          <p className="mt-3 flex max-w-xl items-start gap-2 rounded-lg bg-white/10 px-3 py-2 text-[13px] leading-snug">
            <Truck className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>
              Próximo reparto: <b>{fmtDeliveryDay(view.delivery.date)}</b> <span className="text-white/65">· pedí hasta el {fmtDeadline(view.delivery.deadline)}</span>
            </span>
          </p>
        )}
        <form
          className="relative mt-5 max-w-xl"
          onSubmit={(e) => {
            e.preventDefault();
            router.push(link(q ? `/catalogo?q=${encodeURIComponent(q)}` : "/catalogo"));
          }}
        >
          <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-ink-4" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="¿Qué necesitás? Ej.: aceite, yerba, lavandina" className="h-11 w-full rounded-xl bg-white pr-24 pl-10 text-sm text-ink placeholder:text-ink-4 focus:ring-3 focus:ring-white/30 focus:outline-none" type="search" />
          <button className="absolute top-1.5 right-1.5 h-8 rounded-lg bg-accent px-3 text-sm font-medium text-white hover:bg-accent-hover">Buscar</button>
        </form>
      </section>

      <section className="mt-6">
        <h2 className="mb-3 text-base font-semibold">Categorías</h2>
        <div className="scroll-thin -mx-4 flex gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:flex-wrap sm:px-0">
          {view.categories.map((c) => (
            <Link key={c.id} href={link(`/catalogo?cat=${c.id}`)} className="shrink-0 rounded-full border border-line bg-surface px-4 py-2 text-sm text-ink-2 hover:border-accent-line hover:text-accent">
              {c.name}
            </Link>
          ))}
        </div>
      </section>

      {lastOrder && (
        <section className="mt-6 flex flex-col gap-3 rounded-xl border border-line bg-surface p-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-[13px] text-ink-3">Tu último pedido</p>
            <p className="mt-0.5 flex flex-wrap items-center gap-2 text-sm">
              <span className="font-mono font-medium">{orderCode(lastOrder.number)}</span> · {fmtDate(lastOrder.createdAt)} · <span className="tabular font-medium">{fmtMoney(lastOrder.total)}</span>
              <StatusBadge status={lastOrder.status} />
            </p>
          </div>
          <div className="flex gap-2">
            <Link href={link(`/pedidos`)} className="flex h-9 items-center rounded-lg border border-line px-3 text-sm font-medium text-ink-2 hover:bg-surface-2">
              Ver pedidos
            </Link>
            <Link href={link(`/pedidos?repetir=${lastOrder.id}`)} className="flex h-9 items-center gap-1.5 rounded-lg bg-accent px-3 text-sm font-medium text-white hover:bg-accent-hover">
              <Repeat className="h-4 w-4" /> Repetir
            </Link>
          </div>
        </section>
      )}

      {previous.length > 0 && (
        <section className="mt-8">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-base font-semibold">Comprados anteriormente</h2>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {previous.map((p) => (
              <ProductCard key={p.id} p={p} />
            ))}
          </div>
        </section>
      )}

      <section className="mt-8">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-base font-semibold">Productos destacados</h2>
          <Link href={link(`/catalogo`)} className="flex items-center gap-1 text-sm font-medium text-accent">
            Ver catálogo <ArrowRight className="h-4 w-4" />
          </Link>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {featured.map((p) => (
            <ProductCard key={p.id} p={p} />
          ))}
        </div>
      </section>
    </>
  );
}
