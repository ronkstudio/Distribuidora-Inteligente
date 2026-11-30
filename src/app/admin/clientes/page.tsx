"use client";

import { ChevronRight, FileSpreadsheet, Plus, Users } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useMemo, useState } from "react";
import { ClientForm } from "@/components/ClientForm";
import { ImportClientsModal } from "@/components/ImportClientsModal";
import { Badge, Button, Card, EmptyState, PageHeader, SearchInput, Select, cx } from "@/components/ui/primitives";
import { orderTotals } from "@/lib/services/pricing";
import { useDb } from "@/lib/store/StoreProvider";
import { fmtDate, fmtMoney0 } from "@/lib/utils/format";
import { norm } from "@/lib/utils/id";
import { clientHref } from "@/lib/routes";

function ClientsPage() {
  const db = useDb();
  const router = useRouter();
  const sp = useSearchParams();
  const [q, setQ] = useState("");
  const [list, setList] = useState("");
  const [state, setState] = useState("activos");
  const [formOpen, setFormOpen] = useState(sp.get("nuevo") === "1");
  const [importing, setImporting] = useState(sp.get("importar") === "1");

  const rows = useMemo(() => {
    const t = norm(q);
    return db.clients
      .filter((c) => (state === "activos" ? c.active : state === "inactivos" ? !c.active : true))
      .filter((c) => !list || c.priceListId === list)
      .filter((c) => !t || norm(`${c.name} ${c.legalName ?? ""} ${c.contactName} ${c.city} ${c.cuit ?? ""} ${c.phone}`).includes(t))
      .map((c) => {
        const orders = db.orders.filter((o) => o.clientId === c.id && o.status !== "cancelado");
        const last = orders.reduce<string | null>((m, o) => (!m || o.createdAt > m ? o.createdAt : m), null);
        return { c, count: orders.length, total: orders.reduce((s, o) => s + orderTotals(o).total, 0), last };
      })
      .sort((a, b) => a.c.name.localeCompare(b.c.name));
  }, [db, q, list, state]);

  const listName = (id: string) => db.priceLists.find((l) => l.id === id)?.name ?? "—";

  return (
    <>
      <PageHeader
        title="Clientes"
        description={`${db.clients.filter((c) => c.active).length} activos de ${db.clients.length}`}
        actions={
          <>
            <Button icon={<FileSpreadsheet className="h-4 w-4" />} onClick={() => setImporting(true)}>
              Importar / exportar
            </Button>
            <Button variant="primary" icon={<Plus className="h-4 w-4" />} onClick={() => setFormOpen(true)}>
              Nuevo cliente
            </Button>
          </>
        }
      />
      {importing && <ImportClientsModal onClose={() => setImporting(false)} />}
      <Card padded={false}>
        <div className="grid gap-3 border-b border-line-2 p-4 sm:grid-cols-[1fr_220px_160px]">
          <SearchInput value={q} onChange={setQ} placeholder="Buscar por nombre, contacto, localidad o CUIT" />
          <Select value={list} onChange={(e) => setList(e.target.value)} aria-label="Lista de precios">
            <option value="">Todas las listas</option>
            {db.priceLists.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
          </Select>
          <Select value={state} onChange={(e) => setState(e.target.value)} aria-label="Estado">
            <option value="activos">Activos</option>
            <option value="inactivos">Inactivos</option>
            <option value="todos">Todos</option>
          </Select>
        </div>
        {rows.length === 0 ? (
          <EmptyState icon={<Users className="h-5 w-5" />} title="Sin clientes" description="Probá con otra búsqueda o creá un cliente." />
        ) : (
          <>
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-line-2 bg-surface-2 text-left text-[12px] text-ink-3">
                    <th className="px-4 py-2.5 font-medium">Cliente</th>
                    <th className="px-3 py-2.5 font-medium">Contacto</th>
                    <th className="px-3 py-2.5 font-medium">Localidad</th>
                    <th className="px-3 py-2.5 font-medium">Lista</th>
                    <th className="px-3 py-2.5 text-right font-medium">Pedidos</th>
                    <th className="px-3 py-2.5 text-right font-medium">Comprado</th>
                    <th className="px-3 py-2.5 font-medium">Último pedido</th>
                    <th className="px-3 py-2.5" />
                  </tr>
                </thead>
                <tbody>
                  {rows.map(({ c, count, total, last }) => (
                    <tr key={c.id} onClick={() => router.push(clientHref(c.id))} className={cx("cursor-pointer border-b border-line-2 last:border-0 hover:bg-surface-2", !c.active && "opacity-60")}>
                      <td className="px-4 py-3">
                        <p className="font-medium">{c.name}</p>
                        {c.legalName && <p className="text-[12px] text-ink-3">{c.legalName}</p>}
                      </td>
                      <td className="px-3 py-3">
                        <p>{c.contactName}</p>
                        <p className="text-[12px] text-ink-3">{c.phone}</p>
                      </td>
                      <td className="px-3 py-3 text-ink-2">{c.city}</td>
                      <td className="px-3 py-3">
                        <Badge tone="blue">{listName(c.priceListId)}</Badge>
                      </td>
                      <td className="tabular px-3 py-3 text-right">{count}</td>
                      <td className="tabular px-3 py-3 text-right font-medium">{fmtMoney0(total)}</td>
                      <td className="px-3 py-3 text-ink-3">{last ? fmtDate(last) : "—"}</td>
                      <td className="px-3 py-3 text-right">{!c.active ? <Badge>Inactivo</Badge> : <ChevronRight className="ml-auto h-4 w-4 text-ink-4" />}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <ul className="divide-y divide-line-2 md:hidden">
              {rows.map(({ c, count, total }) => (
                <li key={c.id}>
                  <Link href={clientHref(c.id)} className={cx("flex items-center justify-between gap-3 px-4 py-3", !c.active && "opacity-60")}>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium">{c.name}</p>
                      <p className="text-[12px] text-ink-3">
                        {c.contactName} · {c.city}
                      </p>
                      <p className="text-[12px] text-ink-3">{listName(c.priceListId)}</p>
                    </div>
                    <div className="text-right">
                      <p className="tabular text-sm font-medium">{fmtMoney0(total)}</p>
                      <p className="text-[12px] text-ink-3">{count} {count === 1 ? "pedido" : "pedidos"}</p>
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
          </>
        )}
      </Card>
      {formOpen && <ClientForm open onClose={() => setFormOpen(false)} onCreated={(c) => router.push(clientHref(c.id))} />}
    </>
  );
}

export default function Page() {
  return (
    <Suspense>
      <ClientsPage />
    </Suspense>
  );
}
