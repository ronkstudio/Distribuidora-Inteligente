"use client";

import { AlertCircle, Download, FileSpreadsheet, UploadCloud } from "lucide-react";
import { useMemo, useRef, useState } from "react";
import { Modal } from "@/components/ui/Modal";
import { CSV_COLUMNS, applyImport, catalogCsvRows, planImport } from "@/lib/services/importer";
import { useStore } from "@/lib/store/StoreProvider";
import { downloadCSV } from "@/lib/utils/csv";
import { dayKey } from "@/lib/utils/format";
import { Badge, Button, cx } from "./ui/primitives";

/** Importar el catálogo desde una planilla (Excel / Google Sheets guardada como CSV). */
export function ImportProductsModal({ onClose }: { onClose: () => void }) {
  const { db, mutate } = useStore();
  const [text, setText] = useState("");
  const [fileName, setFileName] = useState("");
  const [filter, setFilter] = useState<"todas" | "error">("todas");
  const input = useRef<HTMLInputElement>(null);
  const plan = useMemo(() => (text ? planImport(db, text) : null), [db, text]);
  const counts = plan ? { crear: plan.rows.filter((r) => r.action === "crear").length, actualizar: plan.rows.filter((r) => r.action === "actualizar" && r.changes.some((c) => !c.startsWith("("))).length, error: plan.rows.filter((r) => r.action === "error").length } : null;
  const newCats = plan ? [...new Set(plan.rows.filter((r) => r.newCategory && r.action !== "error").map((r) => r.newCategory!))] : [];

  const load = async (f: File) => {
    if (f.size > 2 * 1024 * 1024) return alert("El archivo supera 2 MB");
    const buf = await f.arrayBuffer();
    // Excel en Windows suele guardar CSV en Latin-1: si UTF-8 falla, se reintenta.
    let t = new TextDecoder("utf-8").decode(buf);
    if (t.includes("�")) t = new TextDecoder("windows-1252").decode(buf);
    setFileName(f.name);
    setText(t);
  };

  const exportCatalog = () => downloadCSV(`catalogo-${dayKey(new Date())}.csv`, [...CSV_COLUMNS], catalogCsvRows(db));
  const exportTemplate = () =>
    downloadCSV("plantilla-productos.csv", [...CSV_COLUMNS], [["ABC-001", "Arroz largo fino", "Gallo", "Almacén", "1 kg", "paquete", 1900, 1300, 100, 20, "Bulto x10", 10, 5, "arroz, arroz largo", "si"]]);

  const apply = () => {
    const r = mutate((d) => applyImport(d, text));
    if (r) onClose();
  };

  const rows = plan?.rows.filter((r) => filter === "todas" || r.action === "error") ?? [];

  return (
    <Modal
      open
      onClose={onClose}
      size="xl"
      title="Importar productos desde planilla"
      description="Excel o Google Sheets guardado como CSV. Se busca cada producto por su código: si existe se actualiza, si no se crea."
      footer={
        <>
          <Button onClick={onClose}>Cancelar</Button>
          <Button variant="primary" onClick={apply} disabled={!counts || counts.crear + counts.actualizar === 0}>
            {counts ? `Importar ${counts.crear} nuevos y ${counts.actualizar} cambios` : "Importar"}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <button onClick={exportCatalog} className="flex items-start gap-3 rounded-lg border border-line p-3 text-left hover:bg-surface-2">
            <Download className="mt-0.5 h-4 w-4 text-accent" />
            <span>
              <span className="block text-sm font-medium">Descargar catálogo actual</span>
              <span className="text-[12px] text-ink-3">Editalo en la planilla (precios, nombres, mínimos) y volvé a importarlo.</span>
            </span>
          </button>
          <button onClick={exportTemplate} className="flex items-start gap-3 rounded-lg border border-line p-3 text-left hover:bg-surface-2">
            <FileSpreadsheet className="mt-0.5 h-4 w-4 text-accent" />
            <span>
              <span className="block text-sm font-medium">Descargar plantilla vacía</span>
              <span className="text-[12px] text-ink-3">Columnas obligatorias: código, nombre y precio (y categoría para productos nuevos).</span>
            </span>
          </button>
        </div>

        <div
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            const f = e.dataTransfer.files[0];
            if (f) load(f);
          }}
          className="flex flex-col items-center gap-2 rounded-lg border border-dashed border-line bg-surface-2 px-4 py-6 text-center"
        >
          <UploadCloud className="h-5 w-5 text-ink-3" />
          <p className="text-sm">{fileName ? <b>{fileName}</b> : "Arrastrá el archivo CSV o elegilo"}</p>
          <Button size="sm" onClick={() => input.current?.click()}>
            {fileName ? "Elegir otro archivo" : "Elegir archivo"}
          </Button>
          <input
            ref={input}
            type="file"
            accept=".csv,text/csv,.txt"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) load(f);
              e.target.value = "";
            }}
          />
          <p className="text-[12px] text-ink-3">Acepta separador ; o , y números como 1.234,56 o 1234.56. El stock de productos existentes no se modifica.</p>
        </div>

        {plan && plan.missingColumns.length > 0 && (
          <p className="flex items-center gap-2 rounded-md bg-bad-soft px-3 py-2 text-[13px] text-bad">
            <AlertCircle className="h-4 w-4" /> Faltan columnas obligatorias: {plan.missingColumns.join(", ")}. Descargá la plantilla para ver el formato.
          </p>
        )}

        {plan && counts && plan.rows.length > 0 && (
          <div className="rounded-lg border border-line">
            <div className="flex flex-wrap items-center gap-2 border-b border-line-2 bg-surface-2 px-3 py-2 text-[13px]">
              <Badge tone="green">{counts.crear} nuevos</Badge>
              <Badge tone="blue">{counts.actualizar} con cambios</Badge>
              {counts.error > 0 && <Badge tone="red">{counts.error} con errores (se omiten)</Badge>}
              {newCats.length > 0 && <span className="text-ink-3">Categorías nuevas: {newCats.join(", ")}</span>}
              {counts.error > 0 && (
                <button onClick={() => setFilter(filter === "todas" ? "error" : "todas")} className="ml-auto text-[12px] font-medium text-accent hover:underline">
                  {filter === "todas" ? "Ver solo errores" : "Ver todas"}
                </button>
              )}
            </div>
            <ul className="scroll-thin max-h-64 divide-y divide-line-2 overflow-y-auto text-[13px]">
              {rows.map((r) => (
                <li key={r.line} className="flex items-start gap-3 px-3 py-1.5">
                  <span className="w-10 shrink-0 text-ink-4">#{r.line}</span>
                  <span className="w-24 shrink-0 font-mono text-[12px]">{r.sku || "—"}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate">{r.name || "—"}</span>
                    {r.errors.length > 0 && <span className="block text-[12px] text-bad">{r.errors.join(" · ")}</span>}
                    {r.action === "actualizar" && <span className="block text-[12px] text-ink-3">{r.changes.length ? r.changes.join(" · ") : "sin cambios"}</span>}
                  </span>
                  <span className={cx("shrink-0 text-[12px] font-medium", r.action === "error" ? "text-bad" : r.action === "crear" ? "text-ok" : "text-accent")}>
                    {r.action === "error" ? "Error" : r.action === "crear" ? "Nuevo" : "Actualiza"}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </Modal>
  );
}
