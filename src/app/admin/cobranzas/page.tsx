"use client";

import { AlertTriangle, Banknote, CalendarClock, Download, Users, Wallet } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { PaymentModal } from "@/components/PaymentModal";
import { Badge, Button, Card, EmptyState, PageHeader, Stat, Tabs, cx } from "@/components/ui/primitives";
import { PAYMENT_METHOD_LABEL, receivables } from "@/lib/services/accounts";
import { useDb } from "@/lib/store/StoreProvider";
import { clientHref } from "@/lib/routes";
import { downloadCSV } from "@/lib/utils/csv";
import { dayKey, fmtDate, fmtMoney, fmtMoney0, plural } from "@/lib/utils/format";

/** Antigüedad de la deuda: semáforo simple. */
function AgeBadge({ days }: { days: number }) {
  if (days > 30) return <Badge tone="red">{days} días</Badge>;
  if (days > 15) return <Badge tone="orange">{days} días</Badge>;
  return <Badge tone="slate">{days} días</Badge>;
}

export default function CollectionsPage() {
  const db = useDb();
  const r = useMemo(() => receivables(db), [db]);
  const [tab, setTab] = useState<"saldos" | "cobros">("saldos");
  const [paying, setPaying] = useState<string | null>(null);
  const since = Date.now() - 30 * 86400000;
  const recent = db.payments.filter((p) => new Date(p.at).getTime() >= since);
  const collected30 = recent.reduce((s, p) => s + p.amount, 0);
  const clientName = (id: string) => db.clients.find((c) => c.id === id)?.name ?? "—";

  const exportCsv = () =>
    downloadCSV(
      `cuentas-a-cobrar-${dayKey(new Date())}.csv`,
      ["Cliente", "CUIT", "Teléfono", "Saldo", "Entregas impagas", "Días de la más antigua", "Límite de crédito"],
      r.rows.map((x) => [x.client.name, x.client.cuit ?? "", x.client.phone, x.balance, x.unpaid.length, x.oldestDueDays, x.creditLimit ?? ""]),
    );

  return (
    <>
      <PageHeader
        title="Cobranzas"
        description="Cuentas corrientes de los clientes. Los cobros se registran a mano: no hay conexión con bancos ni medios de pago."
        actions={
          <Button onClick={exportCsv} disabled={!r.rows.length} icon={<Download className="h-4 w-4" />}>
            Exportar CSV
          </Button>
        }
      />
      <div className="mb-6 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Total por cobrar" value={fmtMoney0(r.total)} icon={<Wallet className="h-4 w-4" />} tone="blue" />
        <Stat label="Vencido (+30 días)" value={fmtMoney0(r.overdue30)} icon={<CalendarClock className="h-4 w-4" />} tone={r.overdue30 > 0 ? "red" : "neutral"} />
        <Stat label="Clientes con deuda" value={r.clients} icon={<Users className="h-4 w-4" />} />
        <Stat label="Cobrado en 30 días" value={fmtMoney0(collected30)} sub={plural(recent.length, "cobro")} icon={<Banknote className="h-4 w-4" />} tone="green" />
      </div>

      <Tabs
        value={tab}
        onChange={setTab}
        className="mb-4"
        items={[
          { value: "saldos", label: "Saldos por cliente", count: r.rows.length },
          { value: "cobros", label: "Cobros registrados", count: db.payments.length },
        ]}
      />

      {tab === "saldos" ? (
        <Card padded={false}>
          {r.rows.length === 0 ? (
            <EmptyState icon={<Wallet className="h-5 w-5" />} title="No hay saldos pendientes" description="Todas las entregas están cobradas." />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[720px] text-sm">
                <thead>
                  <tr className="border-b border-line-2 bg-surface-2 text-left text-[12px] text-ink-3">
                    <th className="px-4 py-2.5 font-medium">Cliente</th>
                    <th className="px-3 py-2.5 text-right font-medium">Saldo</th>
                    <th className="px-3 py-2.5 text-right font-medium">Impagas</th>
                    <th className="px-3 py-2.5 font-medium">Antigüedad</th>
                    <th className="px-3 py-2.5 font-medium">Límite de crédito</th>
                    <th className="px-4 py-2.5" />
                  </tr>
                </thead>
                <tbody>
                  {r.rows.map((x) => {
                    const used = x.creditLimit ? Math.min(1, Math.max(0, x.balance / x.creditLimit)) : 0;
                    return (
                      <tr key={x.client.id} className="border-b border-line-2 last:border-0 hover:bg-surface-2">
                        <td className="px-4 py-3">
                          <Link href={clientHref(x.client.id)} className="font-medium hover:text-accent hover:underline">
                            {x.client.name}
                          </Link>
                          <p className="text-[12px] text-ink-3">
                            {x.client.contactName} · {x.client.phone}
                          </p>
                        </td>
                        <td className={cx("tabular px-3 py-3 text-right font-semibold", x.balance < 0 && "text-ok")}>{x.balance < 0 ? `${fmtMoney(-x.balance)} a favor` : fmtMoney(x.balance)}</td>
                        <td className="tabular px-3 py-3 text-right">{x.unpaid.length || "—"}</td>
                        <td className="px-3 py-3">{x.unpaid.length ? <AgeBadge days={x.oldestDueDays} /> : "—"}</td>
                        <td className="px-3 py-3">
                          {x.creditLimit ? (
                            <div className="w-40">
                              <div className="h-1.5 overflow-hidden rounded-full bg-surface-3">
                                <div className={cx("h-full rounded-full", used >= 1 ? "bg-bad" : used > 0.8 ? "bg-warn" : "bg-ok")} style={{ width: `${used * 100}%` }} />
                              </div>
                              <p className="mt-1 flex items-center gap-1 text-[12px] text-ink-3">
                                {x.balance > x.creditLimit && <AlertTriangle className="h-3 w-3 text-bad" />}
                                {fmtMoney0(x.balance)} de {fmtMoney0(x.creditLimit)}
                              </p>
                            </div>
                          ) : (
                            <span className="text-ink-4">Sin límite</span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-right">
                          {x.balance > 0 && (
                            <Button size="sm" variant="success" icon={<Banknote className="h-3.5 w-3.5" />} onClick={() => setPaying(x.client.id)}>
                              Cobrar
                            </Button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      ) : (
        <Card padded={false}>
          {db.payments.length === 0 ? (
            <EmptyState title="Todavía no hay cobros registrados" />
          ) : (
            <ul className="divide-y divide-line-2 text-sm">
              {db.payments.slice(0, 200).map((p) => (
                <li key={p.id} className="flex items-center gap-3 px-4 py-2.5">
                  <span className="w-20 shrink-0 text-[12px] text-ink-3">{fmtDate(p.at)}</span>
                  <Link href={clientHref(p.clientId)} className="min-w-0 flex-1 truncate font-medium hover:text-accent hover:underline">
                    {clientName(p.clientId)}
                  </Link>
                  <Badge tone="slate">{PAYMENT_METHOD_LABEL[p.method]}</Badge>
                  <span className="hidden w-48 truncate text-[12px] text-ink-3 md:inline">{p.note ?? ""}</span>
                  <span className="tabular w-28 text-right font-medium text-ok">{fmtMoney(p.amount)}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      )}
      {paying && <PaymentModal clientId={paying} onClose={() => setPaying(null)} />}
    </>
  );
}
