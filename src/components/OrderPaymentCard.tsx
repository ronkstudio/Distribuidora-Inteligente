"use client";

import { Banknote, CheckCircle2 } from "lucide-react";
import { useState } from "react";
import type { Order } from "@/lib/domain/types";
import { clientAccount, orderPayment } from "@/lib/services/accounts";
import { useDb } from "@/lib/store/StoreProvider";
import { fmtMoney } from "@/lib/utils/format";
import { PaymentModal } from "./PaymentModal";
import { Badge, Button, Card, CardHeader, KeyValue } from "./ui/primitives";

/** Estado de cobro del pedido (solo entregados) o saldo del cliente antes de entregar. */
export function OrderPaymentCard({ order }: { order: Order }) {
  const db = useDb();
  const [paying, setPaying] = useState(false);
  if (order.status === "cancelado") return null;
  const pay = orderPayment(db, order);
  const acc = clientAccount(db, order.clientId);

  return (
    <Card padded={false}>
      <CardHeader
        title="Cobro"
        actions={
          pay ? (
            pay.state === "pagado" ? <Badge tone="green">Cobrado</Badge> : <Badge tone={pay.state === "parcial" ? "orange" : "red"}>{pay.state === "parcial" ? "Pago parcial" : "Pendiente de cobro"}</Badge>
          ) : (
            <Badge tone="slate">Se cobra al entregar</Badge>
          )
        }
      />
      <dl className="px-5 py-3">
        {pay ? (
          <>
            <KeyValue label="Total del pedido">{fmtMoney(pay.total)}</KeyValue>
            <KeyValue label="Cobrado">{fmtMoney(pay.paid)}</KeyValue>
            <KeyValue label="Pendiente">
              <span className={pay.due > 0 ? "font-semibold text-ink" : ""}>{fmtMoney(pay.due)}</span>
            </KeyValue>
          </>
        ) : null}
        <KeyValue label="Saldo de la cuenta">
          {acc.balance > 0.009 ? fmtMoney(acc.balance) : acc.balance < -0.009 ? `${fmtMoney(-acc.balance)} a favor` : "Al día"}
          {acc.creditLimit ? <span className="text-ink-3"> · límite {fmtMoney(acc.creditLimit)}</span> : null}
        </KeyValue>
      </dl>
      {pay && pay.due > 0 ? (
        <div className="border-t border-line-2 px-4 py-3">
          <Button variant="success" size="sm" className="w-full" icon={<Banknote className="h-3.5 w-3.5" />} onClick={() => setPaying(true)}>
            Registrar cobro de {fmtMoney(pay.due)}
          </Button>
        </div>
      ) : pay ? (
        <p className="flex items-center gap-1.5 border-t border-line-2 px-4 py-3 text-[13px] text-ok">
          <CheckCircle2 className="h-4 w-4" /> Pedido cobrado
        </p>
      ) : null}
      {paying && pay && <PaymentModal clientId={order.clientId} orderId={order.id} suggested={pay.due} onClose={() => setPaying(false)} />}
    </Card>
  );
}
