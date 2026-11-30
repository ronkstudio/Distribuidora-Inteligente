"use client";

import { Banknote, Trash2 } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { useConfirm } from "@/components/ui/Modal";
import { clientAccount, deletePayment } from "@/lib/services/accounts";
import { useStore } from "@/lib/store/StoreProvider";
import { orderHref } from "@/lib/routes";
import { fmtDate, fmtMoney, plural } from "@/lib/utils/format";
import { PaymentModal } from "./PaymentModal";
import { Badge, Button, Card, CardHeader, EmptyState, cx } from "./ui/primitives";

/** Cuenta corriente del cliente: saldo, límite de crédito, entregas impagas y movimientos. */
export function ClientAccountCard({ clientId }: { clientId: string }) {
  const { db, mutate } = useStore();
  const confirm = useConfirm();
  const acc = clientAccount(db, clientId);
  const [paying, setPaying] = useState(false);
  const [all, setAll] = useState(false);
  const lines = all ? acc.lines : acc.lines.slice(0, 6);
  const overLimit = acc.creditAvailable !== undefined && acc.creditAvailable < 0;

  const undo = async (paymentId: string, amount: number) => {
    const ok = await confirm({ title: "Anular cobro", message: `Se quitará el cobro de ${fmtMoney(amount)} y el saldo volverá a subir. Queda registrado en el historial.`, confirmLabel: "Anular cobro", danger: true });
    if (ok) mutate((d) => deletePayment(d, paymentId), "Cobro anulado");
  };

  return (
    <Card padded={false}>
      <CardHeader
        title="Cuenta corriente"
        subtitle="La deuda se genera al entregar. Los cobros se aplican al pedido indicado o, si no, a lo más antiguo"
        actions={
          <Button size="sm" variant="success" icon={<Banknote className="h-3.5 w-3.5" />} onClick={() => setPaying(true)}>
            Registrar cobro
          </Button>
        }
      />
      <div className="grid grid-cols-2 gap-px border-b border-line-2 bg-line-2 sm:grid-cols-3">
        <div className="bg-surface px-4 py-3">
          <p className="text-[12px] text-ink-3">Saldo</p>
          <p className={cx("tabular text-xl font-semibold", acc.balance > 0.009 ? "text-ink" : "text-ok")}>
            {acc.balance < -0.009 ? `${fmtMoney(-acc.balance)} a favor` : acc.balance > 0.009 ? fmtMoney(acc.balance) : "Al día"}
          </p>
          {acc.unpaid.length > 0 && <p className="text-[12px] text-ink-3">{plural(acc.unpaid.length, "entrega impaga", "entregas impagas")} · {acc.unpaid.length === 1 ? "hace" : "la más antigua hace"} {plural(acc.oldestDueDays, "día")}</p>}
        </div>
        <div className="bg-surface px-4 py-3">
          <p className="text-[12px] text-ink-3">Límite de crédito</p>
          <p className="tabular text-xl font-semibold">{acc.creditLimit ? fmtMoney(acc.creditLimit) : "Sin límite"}</p>
          {acc.creditAvailable !== undefined && (
            <p className={cx("text-[12px]", overLimit ? "font-medium text-bad" : "text-ink-3")}>{overLimit ? `Excedido en ${fmtMoney(-acc.creditAvailable)}` : `Disponible ${fmtMoney(acc.creditAvailable)}`}</p>
          )}
        </div>
        <div className="col-span-2 bg-surface px-4 py-3 sm:col-span-1">
          <p className="text-[12px] text-ink-3">Cobrado en total</p>
          <p className="tabular text-xl font-semibold">{fmtMoney(acc.paidTotal)}</p>
          <p className="text-[12px] text-ink-3">de {fmtMoney(acc.debt)} entregado</p>
        </div>
      </div>
      {lines.length === 0 ? (
        <EmptyState title="Sin movimientos" description="Cuando se entregue un pedido aparecerá acá." />
      ) : (
        <>
          <ul className="divide-y divide-line-2 text-sm">
            {lines.map((l) => (
              <li key={(l.orderId ?? l.paymentId) + l.at} className="flex items-center gap-3 px-4 py-2.5">
                <span className="w-20 shrink-0 text-[12px] text-ink-3">{fmtDate(l.at)}</span>
                <span className="min-w-0 flex-1 truncate">
                  {l.orderId ? (
                    <Link href={orderHref(l.orderId)} className="hover:text-accent hover:underline">
                      {l.description}
                    </Link>
                  ) : (
                    l.description
                  )}
                </span>
                {l.orderId &&
                  (() => {
                    const st = acc.orders.find((o) => o.order.id === l.orderId)?.state;
                    return st && st !== "pagado" ? <Badge tone={st === "parcial" ? "orange" : "red"}>{st === "parcial" ? "Parcial" : "Impaga"}</Badge> : null;
                  })()}
                <span className={cx("tabular w-28 text-right", l.credit ? "font-medium text-ok" : "")}>{l.credit ? `−${fmtMoney(l.credit)}` : fmtMoney(l.debit)}</span>
                <span className="tabular hidden w-28 text-right text-ink-3 sm:inline">{fmtMoney(l.balance)}</span>
                {l.paymentId ? (
                  <button onClick={() => undo(l.paymentId!, l.credit)} className="rounded p-1 text-ink-4 hover:bg-bad-soft hover:text-bad" aria-label="Anular cobro" title="Anular cobro">
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                ) : (
                  <span className="w-[22px]" />
                )}
              </li>
            ))}
          </ul>
          {acc.lines.length > 6 && (
            <button onClick={() => setAll((v) => !v)} className="w-full border-t border-line-2 py-2 text-[13px] font-medium text-accent hover:bg-surface-2">
              {all ? "Ver menos" : `Ver los ${acc.lines.length} movimientos`}
            </button>
          )}
        </>
      )}
      {paying && <PaymentModal clientId={clientId} onClose={() => setPaying(false)} />}
    </Card>
  );
}
