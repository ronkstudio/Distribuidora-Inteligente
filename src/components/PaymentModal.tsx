"use client";

import { useState } from "react";
import { Modal } from "@/components/ui/Modal";
import { PAYMENT_METHODS, type PaymentMethod } from "@/lib/domain/types";
import { PAYMENT_METHOD_LABEL, clientAccount, registerPayment } from "@/lib/services/accounts";
import { useStore } from "@/lib/store/StoreProvider";
import { fmtMoney } from "@/lib/utils/format";
import { Button, Field, Input, Select, cx } from "./ui/primitives";

/** Registrar un cobro (manual: efectivo, transferencia, cheque). Se imputa a la deuda más antigua. */
export function PaymentModal({ clientId, orderId, suggested, onClose }: { clientId: string; orderId?: string; suggested?: number; onClose: () => void }) {
  const { db, mutate } = useStore();
  const acc = clientAccount(db, clientId);
  const client = db.clients.find((c) => c.id === clientId);
  const [amount, setAmount] = useState<number | "">(suggested && suggested > 0 ? suggested : acc.balance > 0 ? acc.balance : "");
  const [method, setMethod] = useState<PaymentMethod>("efectivo");
  const [note, setNote] = useState("");
  const after = acc.balance - Number(amount || 0);

  const submit = () => {
    const r = mutate((d) => registerPayment(d, { clientId, amount: Number(amount), method, note, orderId }), "Cobro registrado");
    if (r) onClose();
  };

  return (
    <Modal
      open
      onClose={onClose}
      title="Registrar cobro"
      description={`${client?.name ?? ""} · saldo actual ${fmtMoney(acc.balance)}`}
      footer={
        <>
          <Button onClick={onClose}>Cancelar</Button>
          <Button variant="success" onClick={submit} disabled={!(Number(amount) > 0)}>
            Registrar {Number(amount) > 0 ? fmtMoney(Number(amount)) : "cobro"}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-3">
          <Field label="Importe">
            <Input type="number" min={0} step="0.01" value={amount} onChange={(e) => setAmount(e.target.value === "" ? "" : Number(e.target.value))} autoFocus />
          </Field>
          <Field label="Medio">
            <Select value={method} onChange={(e) => setMethod(e.target.value as PaymentMethod)}>
              {PAYMENT_METHODS.map((m) => (
                <option key={m} value={m}>
                  {PAYMENT_METHOD_LABEL[m]}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <Field label="Referencia (opcional)">
          <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder={method === "transferencia" ? "N° de operación" : method === "cheque" ? "Banco y n° de cheque" : "Ej.: cobró el chofer"} />
        </Field>
        {Number(amount) > 0 && (
          <p className={cx("rounded-md px-3 py-2 text-[13px]", after < -0.009 ? "bg-accent-soft text-accent" : "bg-surface-2 text-ink-2")}>
            Saldo después del cobro: <b className="tabular">{fmtMoney(Math.abs(after))}</b> {after < -0.009 ? "a favor del cliente" : after > 0.009 ? "pendiente" : "· cuenta al día"}
          </p>
        )}
        <p className="text-[12px] text-ink-3">{orderId ? "El cobro se aplica a este pedido; si sobra, a las entregas más antiguas impagas." : "El cobro se aplica a las entregas más antiguas que estén impagas."} No se conecta con bancos ni medios de pago.</p>
      </div>
    </Modal>
  );
}
