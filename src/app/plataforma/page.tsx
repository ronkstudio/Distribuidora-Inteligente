"use client";

import { AlertTriangle, Building2, Download, LogOut, Mail, Plus, RefreshCw, Store, Trash2, Wallet } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Modal, useConfirm } from "@/components/ui/Modal";
import { useToast } from "@/components/ui/Toast";
import { Badge, Button, Card, CardHeader, EmptyState, Field, Input, KeyValue, SearchInput, Select, Stat, Tabs, Textarea, cx } from "@/components/ui/primitives";
import {
  METHOD_LABEL,
  STATUS_LABEL,
  STATUS_TONE,
  deletePayment,
  fmtPeriod,
  isPlatformAdmin,
  listCompanies,
  listPayments,
  paymentState,
  periodOf,
  registerPayment,
  saveAccount,
  trialDaysLeft,
  type AccountStatus,
  type PaymentMethod,
  type PlatformCompany,
  type PlatformPayment,
} from "@/lib/cloud/platform";
import { BASE_PATH, CLOUD_ENABLED, cloudError, supabase } from "@/lib/cloud/supabase";
import { downloadCSV } from "@/lib/utils/csv";
import { fmtDate, fmtMoney, fmtRelative } from "@/lib/utils/format";

const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const today = () => new Date().toISOString().slice(0, 10);

function Centered({ children }: { children: React.ReactNode }) {
  return (
    <main className="flex min-h-screen items-center justify-center bg-surface-2 p-6">
      <div className="w-full max-w-sm rounded-xl border border-line bg-surface p-6 text-center shadow-[var(--shadow-card)]">{children}</div>
    </main>
  );
}

/* ------------------------------ Ficha de una distribuidora ------------------------------ */

function CompanyModal({ c, payments, onClose, onChanged }: { c: PlatformCompany; payments: PlatformPayment[]; onClose: () => void; onChanged: () => Promise<void> }) {
  const toast = useToast();
  const confirm = useConfirm();
  const [acc, setAcc] = useState({ status: c.status, monthlyFee: String(c.monthlyFee || ""), trialUntil: c.trialUntil ?? "", notes: c.notes });
  const [pay, setPay] = useState({ amount: String(c.monthlyFee || ""), paidOn: today(), period: periodOf(), method: "transferencia" as PaymentMethod, note: "" });
  const [busy, setBusy] = useState(false);
  const mine = payments.filter((p) => p.companyId === c.companyId);
  const dirty = acc.status !== c.status || Number(acc.monthlyFee || 0) !== c.monthlyFee || (acc.trialUntil || null) !== c.trialUntil || acc.notes !== c.notes;

  const run = async (fn: () => Promise<void>, ok: string) => {
    setBusy(true);
    try {
      await fn();
      await onChanged();
      toast.success(ok);
      return true;
    } catch (e) {
      toast.error(cloudError(e));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const saveAcc = () =>
    run(() => saveAccount(c.companyId, { status: acc.status, monthlyFee: Number(acc.monthlyFee || 0), trialUntil: acc.trialUntil || null, notes: acc.notes.trim() }), "Cuenta guardada");

  const addPay = async () => {
    const amount = Number(pay.amount.replace(",", "."));
    if (!(amount > 0)) return toast.error("Ingresá el monto");
    if (!/^\d{4}-\d{2}$/.test(pay.period)) return toast.error("Elegí el mes que paga");
    if (await run(() => registerPayment(c.companyId, { ...pay, amount, note: pay.note.trim() }), "Pago registrado")) setPay((p) => ({ ...p, note: "" }));
  };

  const delPay = async (p: PlatformPayment) => {
    const ok = await confirm({ title: "¿Borrar este pago?", message: `${fmtMoney(p.amount)} de ${fmtPeriod(p.period)}, cargado el ${fmtDate(`${p.paidOn}T12:00:00`)}.`, confirmLabel: "Borrar", danger: true });
    if (ok) await run(() => deletePayment(p.id), "Pago borrado");
  };

  return (
    <Modal open onClose={onClose} title={c.name} description={`Cliente desde el ${fmtDate(c.createdAt)}`} size="lg">
      <div className="space-y-5">
        <div className="grid gap-x-6 sm:grid-cols-2">
          <KeyValue label="Dueño">
            {c.ownerEmail ? (
              <a href={`mailto:${c.ownerEmail}`} className="text-accent hover:underline">
                {c.ownerEmail}
              </a>
            ) : (
              "—"
            )}
          </KeyValue>
          <KeyValue label="Personas en el equipo">{c.members}</KeyValue>
          <KeyValue label="Pedidos (30 días)">
            {c.orders30d} <span className="text-ink-3">· {c.portalOrders30d} por el portal</span>
          </KeyValue>
          <KeyValue label="Pedidos en total">{c.orders}</KeyValue>
          <KeyValue label="Clientes · productos">
            {c.clients} · {c.products}
          </KeyValue>
          <KeyValue label="Última actividad">{fmtRelative(c.lastActivity)}</KeyValue>
        </div>

        <div className="rounded-xl border border-line p-4">
          <p className="mb-3 text-sm font-semibold">Cuenta</p>
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Estado">
              <Select value={acc.status} onChange={(e) => setAcc({ ...acc, status: e.target.value as AccountStatus })}>
                {(Object.keys(STATUS_LABEL) as AccountStatus[]).map((s) => (
                  <option key={s} value={s}>
                    {STATUS_LABEL[s]}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Cuota mensual ($)">
              <Input inputMode="decimal" value={acc.monthlyFee} onChange={(e) => setAcc({ ...acc, monthlyFee: e.target.value.replace(/[^\d.,]/g, "") })} placeholder="0" />
            </Field>
            <Field label="Prueba hasta">
              <Input type="date" value={acc.trialUntil} onChange={(e) => setAcc({ ...acc, trialUntil: e.target.value })} disabled={acc.status !== "prueba"} />
            </Field>
            <Field label="Notas" className="sm:col-span-3">
              <Textarea value={acc.notes} onChange={(e) => setAcc({ ...acc, notes: e.target.value })} placeholder="Ej.: arregló pagar los 10 de cada mes" className="min-h-[60px]" />
            </Field>
          </div>
          {(acc.status === "suspendida" || acc.status === "baja") && (
            <p className="mt-3 rounded-lg border border-warn-line bg-warn-soft px-3 py-2 text-[13px] text-ink-2">
              <b>Queda bloqueada:</b> su equipo ve un aviso en lugar del panel y sus comercios no pueden hacer pedidos. No se borra nada; al pasarla a activa vuelve todo.
            </p>
          )}
          <div className="mt-3 flex justify-end">
            <Button variant="primary" onClick={saveAcc} disabled={!dirty || busy}>
              Guardar cuenta
            </Button>
          </div>
        </div>

        <div className="rounded-xl border border-line p-4">
          <p className="mb-3 text-sm font-semibold">Registrar un pago</p>
          <div className="grid gap-3 sm:grid-cols-4">
            <Field label="Monto ($)">
              <Input inputMode="decimal" value={pay.amount} onChange={(e) => setPay({ ...pay, amount: e.target.value.replace(/[^\d.,]/g, "") })} />
            </Field>
            <Field label="Mes que paga">
              <Input type="month" value={pay.period} onChange={(e) => setPay({ ...pay, period: e.target.value })} />
            </Field>
            <Field label="Fecha de pago">
              <Input type="date" value={pay.paidOn} onChange={(e) => setPay({ ...pay, paidOn: e.target.value })} />
            </Field>
            <Field label="Medio">
              <Select value={pay.method} onChange={(e) => setPay({ ...pay, method: e.target.value as PaymentMethod })}>
                {(Object.keys(METHOD_LABEL) as PaymentMethod[]).map((m) => (
                  <option key={m} value={m}>
                    {METHOD_LABEL[m]}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Nota" className="sm:col-span-3">
              <Input value={pay.note} onChange={(e) => setPay({ ...pay, note: e.target.value })} placeholder="Opcional" />
            </Field>
            <div className="flex items-end">
              <Button variant="primary" icon={<Plus className="h-4 w-4" />} onClick={addPay} disabled={busy} className="w-full">
                Registrar
              </Button>
            </div>
          </div>
        </div>

        <div>
          <p className="mb-2 text-sm font-semibold">
            Pagos <span className="font-normal text-ink-3">· total {fmtMoney(c.paidTotal)}</span>
          </p>
          {mine.length === 0 ? (
            <p className="text-sm text-ink-3">Todavía no hay pagos cargados.</p>
          ) : (
            <ul className="divide-y divide-line-2 rounded-xl border border-line">
              {mine.map((p) => (
                <li key={p.id} className="flex items-center gap-3 px-3 py-2 text-sm">
                  <span className="min-w-0 flex-1">
                    <b>{fmtPeriod(p.period)}</b>
                    <span className="text-ink-3">
                      {" "}
                      · {fmtDate(`${p.paidOn}T12:00:00`)} · {METHOD_LABEL[p.method]}
                      {p.note && ` · ${p.note}`}
                    </span>
                  </span>
                  <span className="tabular font-medium">{fmtMoney(p.amount)}</span>
                  <button onClick={() => delPay(p)} className="rounded-md p-1.5 text-ink-4 hover:bg-bad-soft hover:text-bad" aria-label="Borrar pago">
                    <Trash2 className="h-4 w-4" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </Modal>
  );
}

/* ------------------------------ Panel ------------------------------ */

function StateCell({ c, payments }: { c: PlatformCompany; payments: PlatformPayment[] }) {
  const left = trialDaysLeft(c);
  const ps = paymentState(c, payments);
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <Badge tone={STATUS_TONE[c.status]} dot>
        {STATUS_LABEL[c.status]}
      </Badge>
      {left !== null && <span className={cx("text-[12px]", left < 0 ? "font-medium text-bad" : left <= 7 ? "text-warn" : "text-ink-3")}>{left < 0 ? `venció hace ${-left} d` : left === 0 ? "vence hoy" : `${left} d`}</span>}
      {ps === "al_dia" && <Badge tone="green">Pagó el mes</Badge>}
      {ps === "debe" && <Badge tone="red">Debe el mes</Badge>}
    </div>
  );
}

function Platform({ email }: { email: string }) {
  const toast = useToast();
  const [companies, setCompanies] = useState<PlatformCompany[] | null>(null);
  const [payments, setPayments] = useState<PlatformPayment[]>([]);
  const [tab, setTab] = useState<"distribuidoras" | "pagos">("distribuidoras");
  const [q, setQ] = useState("");
  const [status, setStatus] = useState<"" | AccountStatus | "debe">("");
  const [open, setOpen] = useState<string | null>(null);
  const [month, setMonth] = useState("");
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [c, p] = await Promise.all([listCompanies(), listPayments()]);
      setCompanies(c);
      setPayments(p);
    } catch (e) {
      toast.error(cloudError(e));
    } finally {
      setLoading(false);
    }
  }, [toast]);
  useEffect(() => {
    load();
  }, [load]);

  const period = periodOf();
  const kpi = useMemo(() => {
    const cs = companies ?? [];
    const active = cs.filter((c) => c.status === "activa");
    const owing = active.filter((c) => paymentState(c, payments, period) === "debe");
    const trials = cs.filter((c) => c.status === "prueba");
    const ending = trials.filter((c) => (trialDaysLeft(c) ?? 99) <= 7);
    const paidMonth = payments.filter((p) => p.paidOn.slice(0, 7) === period).reduce((s, p) => s + p.amount, 0);
    const mrr = active.reduce((s, c) => s + c.monthlyFee, 0);
    const idle = cs.filter((c) => c.status !== "baja" && Date.now() - new Date(c.lastActivity).getTime() > 14 * 86400000);
    return { total: cs.length, active: active.length, owing, owingAmount: owing.reduce((s, c) => s + c.monthlyFee, 0), trials: trials.length, ending: ending.length, paidMonth, mrr, idle: idle.length };
  }, [companies, payments, period]);

  const rows = useMemo(() => {
    const t = norm(q.trim());
    return (companies ?? [])
      .filter((c) => (status === "debe" ? paymentState(c, payments, period) === "debe" : !status || c.status === status))
      .filter((c) => !t || norm(`${c.name} ${c.ownerEmail ?? ""}`).includes(t));
  }, [companies, payments, q, status, period]);

  const months = useMemo(() => [...new Set(payments.map((p) => p.period))].sort().reverse(), [payments]);
  const shownPayments = payments.filter((p) => !month || p.period === month);
  const current = companies?.find((c) => c.companyId === open) ?? null;

  const exportPayments = () =>
    downloadCSV(
      `pagos-plataforma${month ? `-${month}` : ""}.csv`,
      ["Fecha", "Distribuidora", "Mes", "Medio", "Monto", "Nota"],
      shownPayments.map((p) => [p.paidOn, p.companyName, p.period, METHOD_LABEL[p.method], p.amount, p.note]),
    );

  const signOut = async () => {
    await supabase().auth.signOut();
    window.location.replace(`${BASE_PATH}/ingresar/`);
  };

  return (
    <div className="min-h-screen bg-surface-2">
      <header className="border-b border-line bg-navy text-white">
        <div className="mx-auto flex h-14 max-w-6xl items-center gap-3 px-4">
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-white text-[12px] font-semibold text-navy">DI</span>
          <div className="min-w-0">
            <p className="truncate text-[15px] font-semibold leading-tight">Distribuidora Inteligente</p>
            <p className="text-[11px] tracking-wide text-white/60 uppercase">Panel de la plataforma</p>
          </div>
          <div className="ml-auto flex items-center gap-1">
            <Link href="/admin" className="hidden items-center gap-1.5 rounded-md px-2.5 py-1.5 text-[13px] text-white/80 hover:bg-white/10 hover:text-white sm:flex">
              <Store className="h-4 w-4" /> Mi distribuidora
            </Link>
            <span className="hidden max-w-[200px] truncate px-2 text-[13px] text-white/60 md:block" title={email}>
              {email}
            </span>
            <button onClick={signOut} className="rounded-md p-2 text-white/70 hover:bg-white/10 hover:text-white" title="Cerrar sesión" aria-label="Cerrar sesión">
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-6 px-4 py-6">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-xl font-semibold tracking-tight">Tus distribuidoras</h1>
            <p className="text-sm text-ink-3">Cuentas, uso y pagos. Desde acá no se ven sus productos, clientes ni pedidos.</p>
          </div>
          <Button icon={<RefreshCw className={cx("h-4 w-4", loading && "animate-spin")} />} onClick={load} disabled={loading}>
            Actualizar
          </Button>
        </div>

        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Stat label="Activas" value={kpi.active} sub={`${kpi.total} en total · ${kpi.trials} en prueba`} icon={<Building2 className="h-4 w-4" />} tone="green" />
          <Stat label="Ingreso mensual" value={fmtMoney(kpi.mrr)} sub="Suma de cuotas de las activas" icon={<Wallet className="h-4 w-4" />} tone="blue" />
          <Stat label={`Cobrado en ${fmtPeriod(period).split(" ")[0].toLowerCase()}`} value={fmtMoney(kpi.paidMonth)} sub={`${payments.filter((p) => p.paidOn.slice(0, 7) === period).length} pagos`} icon={<Wallet className="h-4 w-4" />} tone="green" />
          <Stat
            label="Deben el mes"
            value={kpi.owing.length}
            sub={kpi.owing.length ? fmtMoney(kpi.owingAmount) : "Todas al día"}
            icon={<AlertTriangle className="h-4 w-4" />}
            tone={kpi.owing.length ? "red" : "neutral"}
          />
        </div>
        {(kpi.ending > 0 || kpi.idle > 0) && (
          <div className="flex flex-wrap gap-2 text-[13px]">
            {kpi.ending > 0 && <span className="rounded-lg border border-warn-line bg-warn-soft px-3 py-1.5 text-ink-2">{kpi.ending} pruebas terminan en 7 días o menos</span>}
            {kpi.idle > 0 && <span className="rounded-lg border border-line bg-surface px-3 py-1.5 text-ink-2">{kpi.idle} sin actividad hace más de 14 días</span>}
          </div>
        )}

        <Card padded={false}>
          <Tabs
            className="px-3"
            value={tab}
            onChange={setTab}
            items={[
              { value: "distribuidoras", label: "Distribuidoras", count: companies?.length ?? 0 },
              { value: "pagos", label: "Pagos", count: payments.length },
            ]}
          />
          {tab === "distribuidoras" ? (
            <>
              <div className="flex flex-col gap-2 border-b border-line-2 p-3 sm:flex-row">
                <SearchInput value={q} onChange={setQ} placeholder="Buscar por nombre o email" className="sm:max-w-xs" />
                <Select value={status} onChange={(e) => setStatus(e.target.value as typeof status)} className="sm:w-48">
                  <option value="">Todos los estados</option>
                  {(Object.keys(STATUS_LABEL) as AccountStatus[]).map((s) => (
                    <option key={s} value={s}>
                      {STATUS_LABEL[s]}
                    </option>
                  ))}
                  <option value="debe">Deben el mes</option>
                </Select>
              </div>
              {companies === null ? (
                <p className="p-6 text-center text-sm text-ink-3">Cargando…</p>
              ) : rows.length === 0 ? (
                <EmptyState icon={<Building2 className="h-5 w-5" />} title={companies.length ? "Ninguna coincide con el filtro" : "Todavía no hay distribuidoras"} description={companies.length ? undefined : "Cuando alguien cree su cuenta en Ingresar, aparece acá en prueba."} />
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[760px] text-sm">
                    <thead>
                      <tr className="border-b border-line-2 text-left text-[12px] text-ink-3">
                        <th className="px-4 py-2.5 font-medium">Distribuidora</th>
                        <th className="px-3 py-2.5 font-medium">Estado</th>
                        <th className="px-3 py-2.5 text-right font-medium">Pedidos 30 d</th>
                        <th className="px-3 py-2.5 text-right font-medium">Clientes</th>
                        <th className="px-3 py-2.5 font-medium">Actividad</th>
                        <th className="px-4 py-2.5 text-right font-medium">Cuota</th>
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((c) => (
                        <tr key={c.companyId} onClick={() => setOpen(c.companyId)} className="cursor-pointer border-b border-line-2 last:border-0 hover:bg-surface-2">
                          <td className="px-4 py-3">
                            <p className="font-medium">{c.name}</p>
                            <p className="text-[12px] text-ink-3">{c.ownerEmail ?? "sin dueño"}</p>
                          </td>
                          <td className="px-3 py-3">
                            <StateCell c={c} payments={payments} />
                          </td>
                          <td className="tabular px-3 py-3 text-right">
                            {c.orders30d}
                            {c.portalOrders30d > 0 && <span className="block text-[11px] text-ink-3">{c.portalOrders30d} portal</span>}
                          </td>
                          <td className="tabular px-3 py-3 text-right">{c.clients}</td>
                          <td className="px-3 py-3 text-ink-2">{fmtRelative(c.lastActivity)}</td>
                          <td className="tabular px-4 py-3 text-right">{c.monthlyFee > 0 ? fmtMoney(c.monthlyFee) : <span className="text-ink-4">—</span>}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </>
          ) : (
            <>
              <div className="flex flex-col gap-2 border-b border-line-2 p-3 sm:flex-row sm:items-center">
                <Select value={month} onChange={(e) => setMonth(e.target.value)} className="sm:w-56">
                  <option value="">Todos los meses</option>
                  {months.map((m) => (
                    <option key={m} value={m}>
                      {fmtPeriod(m)}
                    </option>
                  ))}
                </Select>
                <p className="text-sm text-ink-3 sm:ml-2">
                  Total: <b className="tabular text-ink">{fmtMoney(shownPayments.reduce((s, p) => s + p.amount, 0))}</b>
                </p>
                <Button icon={<Download className="h-4 w-4" />} onClick={exportPayments} disabled={!shownPayments.length} className="sm:ml-auto">
                  Exportar
                </Button>
              </div>
              {shownPayments.length === 0 ? (
                <EmptyState icon={<Wallet className="h-5 w-5" />} title="No hay pagos cargados" description="Abrí una distribuidora y registrá su pago." />
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[640px] text-sm">
                    <thead>
                      <tr className="border-b border-line-2 text-left text-[12px] text-ink-3">
                        <th className="px-4 py-2.5 font-medium">Fecha</th>
                        <th className="px-3 py-2.5 font-medium">Distribuidora</th>
                        <th className="px-3 py-2.5 font-medium">Mes</th>
                        <th className="px-3 py-2.5 font-medium">Medio</th>
                        <th className="px-4 py-2.5 text-right font-medium">Monto</th>
                      </tr>
                    </thead>
                    <tbody>
                      {shownPayments.map((p) => (
                        <tr key={p.id} onClick={() => p.companyId && setOpen(p.companyId)} className={cx("border-b border-line-2 last:border-0", p.companyId && "cursor-pointer hover:bg-surface-2")}>
                          <td className="px-4 py-2.5 whitespace-nowrap">{fmtDate(`${p.paidOn}T12:00:00`)}</td>
                          <td className="px-3 py-2.5">
                            {p.companyName}
                            {p.note && <span className="block text-[12px] text-ink-3">{p.note}</span>}
                          </td>
                          <td className="px-3 py-2.5">{fmtPeriod(p.period)}</td>
                          <td className="px-3 py-2.5 text-ink-2">{METHOD_LABEL[p.method]}</td>
                          <td className="tabular px-4 py-2.5 text-right font-medium">{fmtMoney(p.amount)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </>
          )}
        </Card>
        <p className="flex items-center gap-1.5 text-[12px] text-ink-3">
          <Mail className="h-3.5 w-3.5" /> Los pagos se cargan a mano: la plataforma no cobra ni se conecta con bancos.
        </p>
      </main>

      {current && <CompanyModal c={current} payments={payments} onClose={() => setOpen(null)} onChanged={load} />}
    </div>
  );
}

/** /plataforma: solo para quien administra el servicio. Las distribuidoras no lo ven. */
export default function PlataformaPage() {
  const [state, setState] = useState<{ kind: "cargando" } | { kind: "sin_sesion" } | { kind: "sin_acceso"; email: string } | { kind: "ok"; email: string } | { kind: "error"; msg: string }>({ kind: "cargando" });

  useEffect(() => {
    if (!CLOUD_ENABLED) return setState({ kind: "error", msg: "La conexión con la base no está configurada." });
    (async () => {
      try {
        const { data } = await supabase().auth.getSession();
        const user = data.session?.user;
        if (!user || user.is_anonymous) return setState({ kind: "sin_sesion" });
        const email = user.email ?? "";
        setState((await isPlatformAdmin()) ? { kind: "ok", email } : { kind: "sin_acceso", email });
      } catch (e) {
        setState({ kind: "error", msg: cloudError(e) });
      }
    })();
  }, []);

  if (state.kind === "ok") return <Platform email={state.email} />;
  if (state.kind === "cargando")
    return (
      <div className="flex min-h-screen items-center justify-center bg-surface-2">
        <span className="h-4 w-4 animate-spin rounded-full border-2 border-line border-t-accent" />
      </div>
    );
  return (
    <Centered>
      <p className="text-base font-semibold">{state.kind === "error" ? "No se pudo abrir el panel" : "Panel de la plataforma"}</p>
      <p className="mt-1 text-sm text-ink-3">
        {state.kind === "sin_sesion" && "Ingresá con tu cuenta para continuar."}
        {state.kind === "sin_acceso" && `La cuenta ${state.email} no administra la plataforma.`}
        {state.kind === "error" && state.msg}
      </p>
      <Link href={state.kind === "sin_sesion" ? "/ingresar" : "/admin"} className="mt-4 inline-flex h-9 items-center rounded-lg bg-accent px-4 text-sm font-medium text-white">
        {state.kind === "sin_sesion" ? "Ingresar" : "Ir al panel"}
      </Link>
    </Centered>
  );
}
