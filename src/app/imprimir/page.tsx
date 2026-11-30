"use client";

import { ArrowLeft, Printer } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { Logo } from "@/components/Logo";
import { Button, EmptyState } from "@/components/ui/primitives";
import { STATUS_LABEL } from "@/lib/domain/constants";
import type { Database, Order } from "@/lib/domain/types";
import { deliveryRoute, excludedOrders, pickingList, restockSuggestions } from "@/lib/services/operations";
import { itemSubtotal, listUnitPrice, orderTotals, presentationPrice } from "@/lib/services/pricing";
import { useDb } from "@/lib/store/StoreProvider";
import { fmtDate, fmtDateTime, fmtMoney, fmtNum, orderCode, plural, unitPlural } from "@/lib/utils/format";

type Kind = "remito" | "preparacion" | "reparto" | "reposicion" | "lista";
const TITLES: Record<Kind, string> = {
  remito: "Remitos",
  preparacion: "Hoja de preparación",
  reparto: "Hoja de reparto",
  reposicion: "Sugerencia de reposición",
  lista: "Lista de precios",
};

/* ---------- Lista de precios para clientes ---------- */

/**
 * Lista de precios para enviar a los comercios (PDF). Solo productos activos, con el
 * precio de la lista elegida por unidad y por bulto. Sin stock ni costos.
 */
function PriceListSheet({ db, listId, clientId }: { db: Database; listId: string; clientId?: string }) {
  const list = db.priceLists.find((l) => l.id === listId);
  if (!list) return <Empty text="La lista de precios no existe." />;
  const client = clientId ? db.clients.find((c) => c.id === clientId) : undefined;
  const products = db.products.filter((p) => p.active);
  return (
    <section className="print-sheet rounded-lg border border-line p-8 text-[13px] shadow-sm">
      <DocHeader
        db={db}
        title="Lista de precios"
        right={
          <>
            <p className="font-medium text-ink">{client ? client.name : list.name}</p>
            <p>Vigente desde el {fmtDate(new Date().toISOString())}</p>
          </>
        }
      />
      {db.categories
        .map((cat) => ({ cat, items: products.filter((p) => p.categoryId === cat.id).sort((a, b) => a.name.localeCompare(b.name)) }))
        .filter((g) => g.items.length)
        .map(({ cat, items }) => (
          <div key={cat.id} className="print-avoid mb-4">
            <p className="mb-1 bg-surface-3 px-2 py-1 text-[11px] font-semibold tracking-wide text-ink-2 uppercase">{cat.name}</p>
            <table className="w-full border-collapse">
              <tbody>
                {items.map((p) => {
                  const unit = listUnitPrice(db, p, list.id);
                  const bulk = [...p.presentations].filter((x) => x.factor > 1).sort((a, b) => b.factor - a.factor)[0];
                  return (
                    <tr key={p.id}>
                      <td className={`${td} w-20 font-mono text-[11px] whitespace-nowrap text-ink-3`}>{p.sku}</td>
                      <td className={td}>
                        {p.name} <span className="text-ink-3">{p.size}</span>
                        {p.brand && <span className="text-[11px] text-ink-3"> · {p.brand}</span>}
                      </td>
                      <td className={`${td} tabular text-right whitespace-nowrap`}>
                        {fmtMoney(presentationPrice(unit, p.presentations.find((x) => x.factor === 1) ?? p.presentations[0]))}
                        <span className="text-[11px] text-ink-3"> /{p.baseUnit}</span>
                      </td>
                      <td className={`${td} tabular text-right whitespace-nowrap`}>
                        {bulk ? (
                          <>
                            {fmtMoney(presentationPrice(unit, bulk))} <span className="text-[11px] text-ink-3">{bulk.name}</span>
                            {bulk.discountPct > 0 && <span className="ml-1 text-[11px] font-medium text-ok">−{bulk.discountPct} %</span>}
                          </>
                        ) : (
                          <span className="text-ink-4">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ))}
      <p className="mt-4 text-[11px] text-ink-3">
        Precios en pesos, sujetos a disponibilidad. Pedidos: {db.settings.phone}
        {db.settings.whatsapp ? ` · WhatsApp ${db.settings.whatsapp}` : ""}
        {db.settings.email ? ` · ${db.settings.email}` : ""}.
      </p>
    </section>
  );
}

/* ---------- Piezas comunes ---------- */

function DocHeader({ db, title, right }: { db: Database; title: string; right?: React.ReactNode }) {
  const s = db.settings;
  return (
    <header className="mb-5 flex items-start justify-between gap-6 border-b-2 border-navy pb-4">
      <div className="flex items-start gap-3">
        <Logo size={44} />
        <div className="text-[12px] leading-snug text-ink-2">
          <p className="text-[16px] font-semibold text-ink">{s.businessName}</p>
          <p>{s.address}</p>
          <p>
            {s.phone}
            {s.email ? ` · ${s.email}` : ""}
          </p>
        </div>
      </div>
      <div className="text-right">
        <p className="text-[18px] font-semibold tracking-tight text-navy">{title}</p>
        <div className="mt-1 text-[12px] text-ink-2">{right}</div>
      </div>
    </header>
  );
}

const th = "border-b border-ink/70 px-2 py-1.5 text-left text-[11px] font-semibold tracking-wide text-ink-2 uppercase";
const td = "border-b border-line px-2 py-1.5 align-top";

function Signature({ label }: { label: string }) {
  return (
    <div className="flex-1">
      <div className="h-10 border-b border-ink/60" />
      <p className="mt-1 text-[11px] text-ink-3">{label}</p>
    </div>
  );
}

/* ---------- Remito ---------- */

function Remito({ db, order, prices }: { db: Database; order: Order; prices: boolean }) {
  const c = db.clients.find((x) => x.id === order.clientId);
  const t = orderTotals(order);
  return (
    <section className="print-sheet print-break mb-8 rounded-lg border border-line p-8 text-[13px] shadow-sm print:mb-0">
      <DocHeader
        db={db}
        title="Remito de pedido"
        right={
          <>
            <p className="font-mono text-[15px] font-semibold text-ink">{orderCode(order.number)}</p>
            <p>Fecha: {fmtDate(order.createdAt)}</p>
            <p>Estado: {STATUS_LABEL[order.status]}</p>
          </>
        }
      />
      <div className="mb-5 grid grid-cols-2 gap-6 text-[12px]">
        <div>
          <p className="mb-1 text-[11px] font-semibold tracking-wide text-ink-3 uppercase">Cliente</p>
          <p className="text-[14px] font-semibold">{c?.name ?? "—"}</p>
          {c?.legalName && <p>{c.legalName}</p>}
          {c?.cuit && <p>CUIT {c.cuit}</p>}
          <p>
            {c?.contactName}
            {c?.phone ? ` · ${c.phone}` : ""}
          </p>
        </div>
        <div>
          <p className="mb-1 text-[11px] font-semibold tracking-wide text-ink-3 uppercase">Entrega</p>
          <p className="font-medium">{order.deliveryAddress || c?.address || "—"}</p>
          <p>{c?.city}</p>
          <p>Fecha de entrega: {order.deliveryDate ? fmtDate(`${order.deliveryDate}T12:00:00`) : "a coordinar"}</p>
        </div>
      </div>
      <table className="w-full border-collapse">
        <thead>
          <tr>
            <th className={th}>Código</th>
            <th className={th}>Producto</th>
            <th className={th}>Presentación</th>
            <th className={`${th} text-right`}>Cant.</th>
            <th className={`${th} text-right`}>Unidades</th>
            {prices && <th className={`${th} text-right`}>Precio</th>}
            {prices && <th className={`${th} text-right`}>Subtotal</th>}
          </tr>
        </thead>
        <tbody>
          {order.items.map((i) => (
            <tr key={i.id} className="print-avoid">
              <td className={`${td} font-mono text-[11px] whitespace-nowrap`}>{i.sku}</td>
              <td className={td}>{i.productName}</td>
              <td className={td}>{i.presentationName}</td>
              <td className={`${td} tabular text-right font-semibold`}>{fmtNum(i.quantity)}</td>
              <td className={`${td} tabular text-right text-ink-3`}>{fmtNum(i.quantity * i.factor)}</td>
              {prices && <td className={`${td} tabular text-right`}>{fmtMoney(i.unitPrice)}</td>}
              {prices && <td className={`${td} tabular text-right`}>{fmtMoney(itemSubtotal(i))}</td>}
            </tr>
          ))}
        </tbody>
      </table>
      <div className="mt-3 flex justify-between gap-6">
        <div className="max-w-[60%] text-[12px] text-ink-2">
          <p>
            {plural(order.items.length, "producto")} · {fmtNum(t.units)} {t.units === 1 ? "bulto" : "bultos"}
          </p>
          {order.notes && (
            <p className="mt-2">
              <span className="font-semibold">Observaciones:</span> {order.notes}
            </p>
          )}
        </div>
        {prices && (
          <dl className="min-w-[200px] text-[13px]">
            <div className="flex justify-between py-0.5">
              <dt className="text-ink-3">Subtotal</dt>
              <dd className="tabular">{fmtMoney(t.subtotal)}</dd>
            </div>
            {t.discount > 0 && (
              <div className="flex justify-between py-0.5">
                <dt className="text-ink-3">Descuento {order.discountPct}%</dt>
                <dd className="tabular">−{fmtMoney(t.discount)}</dd>
              </div>
            )}
            <div className="mt-1 flex justify-between border-t border-ink/70 pt-1 text-[15px] font-semibold">
              <dt>Total</dt>
              <dd className="tabular">{fmtMoney(t.total)}</dd>
            </div>
          </dl>
        )}
      </div>
      <div className="mt-12 flex gap-10">
        <Signature label="Entregó (nombre y firma)" />
        <Signature label="Recibí conforme (nombre, firma y aclaración)" />
      </div>
      <p className="mt-6 text-center text-[10px] text-ink-4">Documento no válido como factura · Emitido {fmtDateTime(new Date().toISOString())}</p>
    </section>
  );
}

/* ---------- Hoja de preparación ---------- */

function Picking({ db, ids }: { db: Database; ids: string[] }) {
  const { orders, rows } = pickingList(db, ids);
  if (!orders.length) return <Empty text="Ninguno de los pedidos elegidos está confirmado y pendiente de preparar. Solo se preparan pedidos confirmados, en preparación o listos." />;
  let lastCat = "";
  return (
    <section className="print-sheet rounded-lg border border-line p-8 text-[13px] shadow-sm">
      <DocHeader
        db={db}
        title="Hoja de preparación"
        right={
          <>
            <p>{fmtDateTime(new Date().toISOString())}</p>
            <p>
              {plural(orders.length, "pedido")} · {plural(rows.length, "producto")}
            </p>
          </>
        }
      />
      <p className="mb-4 text-[12px] text-ink-2">
        <span className="font-semibold">Pedidos:</span>{" "}
        {orders.map((o) => `${orderCode(o.number)} ${db.clients.find((c) => c.id === o.clientId)?.name ?? ""}`).join(" · ")}
      </p>
      <Excluded db={db} ids={ids} />
      <table className="w-full border-collapse">
        <thead>
          <tr>
            <th className={`${th} w-8`}>✓</th>
            <th className={th}>Código</th>
            <th className={th}>Producto</th>
            <th className={th}>A preparar</th>
            <th className={`${th} text-right`}>Total unid.</th>
            <th className={`${th} text-right`}>Stock</th>
            <th className={th}>Pedidos</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const cat = db.categories.find((c) => c.id === r.categoryId)?.name ?? "Otros";
            const header = cat !== lastCat;
            lastCat = cat;
            const short = r.stock < r.totalUnits;
            return [
              header && (
                <tr key={`h-${cat}`} className="print-avoid">
                  <td colSpan={7} className="bg-surface-3 px-2 py-1 text-[11px] font-semibold tracking-wide text-ink-2 uppercase">
                    {cat}
                  </td>
                </tr>
              ),
              <tr key={r.productId} className="print-avoid">
                <td className={td}>
                  <span className="inline-block h-4 w-4 rounded-sm border border-ink/60" />
                </td>
                <td className={`${td} font-mono text-[11px] whitespace-nowrap`}>{r.sku}</td>
                <td className={td}>{r.name}</td>
                <td className={`${td} font-semibold`}>{r.byPresentation.map((p) => `${fmtNum(p.qty)} × ${p.name}`).join(" + ")}</td>
                <td className={`${td} tabular text-right`}>
                  {fmtNum(r.totalUnits)} <span className="text-ink-3">{unitPlural(r.totalUnits, r.baseUnit)}</span>
                </td>
                <td className={`${td} tabular text-right ${short ? "font-semibold text-bad" : "text-ink-3"}`}>
                  {fmtNum(r.stock)}
                  {short ? " ⚠" : ""}
                </td>
                <td className={`${td} text-[11px] text-ink-3`}>{r.orders.join(", ")}</td>
              </tr>,
            ];
          })}
        </tbody>
      </table>
      <p className="mt-3 text-[11px] text-ink-3">⚠ = el stock físico actual no alcanza para el total a preparar.</p>
      <div className="mt-10 flex gap-10">
        <Signature label="Preparó" />
        <Signature label="Controló" />
      </div>
    </section>
  );
}

/* ---------- Hoja de reparto ---------- */

function Route({ db, ids }: { db: Database; ids: string[] }) {
  const groups = deliveryRoute(db, ids);
  if (!groups.length) return <Empty text="Ninguno de los pedidos elegidos está confirmado y pendiente de entrega." />;
  const total = groups.reduce((s, g) => s + g.total, 0);
  const count = groups.reduce((s, g) => s + g.stops.length, 0);
  let n = 0;
  return (
    <section className="print-sheet rounded-lg border border-line p-8 text-[13px] shadow-sm">
      <DocHeader
        db={db}
        title="Hoja de reparto"
        right={
          <>
            <p>{fmtDate(new Date().toISOString())}</p>
            <p>
              {count} entregas · {fmtMoney(total)}
            </p>
          </>
        }
      />
      <Excluded db={db} ids={ids} />
      <div className="mb-4 grid grid-cols-2 gap-6 text-[12px]">
        <p>Chofer: ______________________________</p>
        <p>Vehículo / patente: ____________________</p>
      </div>
      <table className="w-full table-fixed border-collapse">
        <colgroup>
          <col className="w-7" />
          <col className="w-[72px]" />
          <col />
          <col className="w-14" />
          <col className="w-[104px]" />
          <col className="w-[27%]" />
        </colgroup>
        <thead>
          <tr>
            <th className={th}>#</th>
            <th className={th}>Pedido</th>
            <th className={th}>Cliente / dirección</th>
            <th className={`${th} text-right`}>Bultos</th>
            <th className={`${th} text-right`}>Importe</th>
            <th className={th}>Firma / observaciones</th>
          </tr>
        </thead>
        {groups.map((g) => (
            <tbody key={g.city}>
              <tr className="print-avoid">
                <td colSpan={4} className="bg-surface-3 px-2 py-1 text-[12px] font-semibold">
                  {g.city} · {g.stops.length} {g.stops.length === 1 ? "entrega" : "entregas"}
                </td>
                <td className="tabular bg-surface-3 px-2 py-1 text-right text-[12px] font-semibold">{fmtMoney(g.total)}</td>
                <td className="bg-surface-3" />
              </tr>
              {g.stops.map((s) => (
                <tr key={s.order.id} className="print-avoid">
                  <td className={`${td} text-ink-3`}>{++n}</td>
                  <td className={`${td} font-mono text-[12px] whitespace-nowrap`}>{orderCode(s.order.number)}</td>
                  <td className={td}>
                    <p className="font-semibold">{s.clientName}</p>
                    <p className="text-[12px] text-ink-2">
                      {s.address}
                      {s.phone ? ` · ${s.phone}` : ""}
                    </p>
                    {s.order.notes && <p className="text-[11px] text-ink-3">{s.order.notes}</p>}
                  </td>
                  <td className={`${td} tabular text-right`}>{fmtNum(s.packages)}</td>
                  <td className={`${td} tabular text-right font-medium`}>
                    {fmtMoney(s.total)}
                    {s.previousBalance > 0 && <span className="block text-[11px] font-normal text-ink-3">+ saldo ant. {fmtMoney(s.previousBalance)}</span>}
                  </td>
                  <td className={td} />
                </tr>
              ))}
            </tbody>
        ))}
      </table>
      <div className="mt-8 flex gap-10">
        <Signature label="Salida de depósito" />
        <Signature label="Rendición al regreso" />
      </div>
    </section>
  );
}

/* ---------- Reposición ---------- */

function Restock({ db, days }: { db: Database; days: number }) {
  const rows = restockSuggestions(db, days);
  if (!rows.length) return <Empty text="No hay productos para reponer: todos están por encima del stock mínimo." />;
  return (
    <section className="print-sheet rounded-lg border border-line p-8 text-[13px] shadow-sm">
      <DocHeader
        db={db}
        title="Sugerencia de reposición"
        right={
          <>
            <p>{fmtDate(new Date().toISOString())}</p>
            <p>{plural(rows.length, "producto")}</p>
          </>
        }
      />
      <table className="w-full border-collapse">
        <thead>
          <tr>
            <th className={th}>Código</th>
            <th className={th}>Producto</th>
            <th className={`${th} text-right`}>Disponible</th>
            <th className={`${th} text-right`}>Sin reservar</th>
            <th className={`${th} text-right`}>Mínimo</th>
            <th className={`${th} text-right`}>Vendido {days}d</th>
            <th className={th}>Pedir</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.product.id} className="print-avoid">
              <td className={`${td} font-mono text-[11px] whitespace-nowrap`}>{r.product.sku}</td>
              <td className={td}>
                {r.product.name} <span className="text-ink-3">{r.product.size}</span>
                <span className="block text-[11px] text-ink-3">{r.product.brand}</span>
              </td>
              <td className={`${td} tabular text-right`}>{fmtNum(r.available)}</td>
              <td className={`${td} tabular text-right text-ink-3`}>{r.pending ? `−${fmtNum(r.pending)}` : "—"}</td>
              <td className={`${td} tabular text-right text-ink-3`}>{fmtNum(r.product.minStock)}</td>
              <td className={`${td} tabular text-right text-ink-3`}>{fmtNum(r.demand)}</td>
              <td className={`${td} font-semibold`}>
                {fmtNum(r.purchase.qty)} × {r.purchase.name}
                {r.purchase.factor > 1 && <span className="font-normal text-ink-3"> ({fmtNum(r.suggestedUnits)} {unitPlural(r.suggestedUnits, r.product.baseUnit)})</span>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-3 text-[11px] text-ink-3">
        Objetivo por producto: el mayor entre 2 × stock mínimo y lo vendido en los últimos {days} días. Se descuenta lo comprometido en pedidos abiertos sin reserva y se redondea al bulto de compra.
      </p>
    </section>
  );
}

/** Aviso en pantalla (no se imprime) de los pedidos elegidos que quedaron afuera. */
function Excluded({ db, ids }: { db: Database; ids: string[] }) {
  const ex = excludedOrders(db, ids);
  if (!ex.length) return null;
  return (
    <p className="no-print mb-4 rounded-md border border-warn-line bg-warn-soft px-3 py-2 text-[12px] text-ink-2">
      No se incluyen {ex.length} {ex.length === 1 ? "pedido" : "pedidos"} sin confirmar, entregados o cancelados:{" "}
      {ex.map((o) => `${orderCode(o.number)} (${STATUS_LABEL[o.status]})`).join(", ")}. Los que están sin revisar se suman al confirmarlos.
    </p>
  );
}

function Empty({ text }: { text: string }) {
  return (
    <div className="print-sheet rounded-lg border border-line">
      <EmptyState title="Nada para imprimir" description={text} />
    </div>
  );
}

/* ---------- Página ---------- */

function PrintPage() {
  const db = useDb();
  const sp = useSearchParams();
  const router = useRouter();
  const kind = (sp.get("tipo") as Kind) ?? "remito";
  const ids = (sp.get("ids") ?? "").split(",").filter(Boolean);
  const [prices, setPrices] = useState(sp.get("precios") !== "0");
  const orders = ids.map((id) => db.orders.find((o) => o.id === id)).filter((o): o is Order => !!o);
  const remitos = orders.filter((o) => o.status !== "cancelado");
  const title = TITLES[kind] ?? "Documento";

  return (
    <div className="min-h-screen bg-surface-3 print:bg-white">
      <div className="no-print sticky top-0 z-10 border-b border-line bg-surface">
        <div className="mx-auto flex max-w-[210mm] flex-wrap items-center gap-3 px-4 py-3">
          <Button variant="ghost" size="sm" icon={<ArrowLeft className="h-4 w-4" />} onClick={() => (window.history.length > 1 ? router.back() : router.push("/admin/pedidos"))}>
            Volver
          </Button>
          <p className="flex-1 text-sm font-semibold">
            {title}
            {kind === "remito" && remitos.length > 1 ? ` (${remitos.length})` : ""}
          </p>
          {kind === "remito" && (
            <label className="flex items-center gap-2 text-[13px] text-ink-2">
              <input type="checkbox" checked={prices} onChange={(e) => setPrices(e.target.checked)} className="h-4 w-4 accent-[var(--color-accent)]" />
              Mostrar precios
            </label>
          )}
          <Button variant="primary" size="sm" icon={<Printer className="h-4 w-4" />} onClick={() => window.print()}>
            Imprimir / PDF
          </Button>
        </div>
      </div>
      <main className="px-4 py-6 print:p-0">
        {kind === "remito" &&
          (remitos.length ? remitos.map((o) => <Remito key={o.id} db={db} order={o} prices={prices} />) : <Empty text="No hay pedidos válidos para emitir remito (los cancelados se excluyen)." />)}
        {kind === "preparacion" && <Picking db={db} ids={ids} />}
        {kind === "reparto" && <Route db={db} ids={ids} />}
        {kind === "reposicion" && <Restock db={db} days={Number(sp.get("dias")) || 30} />}
        {kind === "lista" && (() => {
          const client = db.clients.find((c) => c.id === sp.get("cliente"));
          return <PriceListSheet db={db} listId={client?.priceListId ?? sp.get("lista") ?? ""} clientId={client?.id} />;
        })()}
      </main>
    </div>
  );
}

export default function Page() {
  return (
    <Suspense>
      <PrintPage />
    </Suspense>
  );
}
