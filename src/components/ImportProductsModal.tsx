"use client";

import { CSV_COLUMNS, applyImport, catalogCsvRows, planImport } from "@/lib/services/importer";
import { CsvImportModal, type CsvImportConfig } from "./CsvImportModal";

const CONFIG: CsvImportConfig = {
  title: "Importar productos desde planilla",
  description: "Excel o Google Sheets guardado como CSV. Se busca cada producto por su código: si existe se actualiza, si no se crea. El stock de productos existentes no se modifica.",
  fileBase: "catalogo",
  columns: CSV_COLUMNS,
  currentLabel: "Descargar catálogo actual",
  currentHint: "Editalo en la planilla (precios, nombres, mínimos) y volvé a importarlo.",
  requiredHint: "Columnas obligatorias: código, nombre y precio (y categoría para productos nuevos).",
  template: ["ABC-001", "Arroz largo fino", "Gallo", "Almacén", "1 kg", "paquete", 1900, 1300, 100, 20, "Bulto x10", 10, 5, "arroz, arroz largo", "si"],
  exportRows: catalogCsvRows,
  plan: planImport,
  apply: applyImport,
};

/** Importar el catálogo desde una planilla. */
export function ImportProductsModal({ onClose }: { onClose: () => void }) {
  return <CsvImportModal config={CONFIG} onClose={onClose} />;
}
