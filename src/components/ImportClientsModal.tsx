"use client";

import { CLIENT_CSV_COLUMNS, applyClientImport, clientsCsvRows, planClientImport } from "@/lib/services/clientImporter";
import { CsvImportModal, type CsvImportConfig } from "./CsvImportModal";

const CONFIG: CsvImportConfig = {
  title: "Importar clientes desde planilla",
  description: "Excel o Google Sheets guardado como CSV. Se busca cada cliente por CUIT o, si no tiene, por nombre: si existe se actualiza, si no se crea.",
  fileBase: "clientes",
  columns: CLIENT_CSV_COLUMNS,
  currentLabel: "Descargar clientes actuales",
  currentHint: "Editalos en la planilla (teléfonos, direcciones, listas) y volvé a importarlos.",
  requiredHint: "Obligatorias: nombre, teléfono, dirección y localidad. La lista de precios va por nombre.",
  template: ["Almacén Ejemplo", "Ejemplo S.R.L.", "30-12345678-9", "Juan Pérez", "11 5555-0000", "compras@ejemplo.com", "Mitre 123", "Morón", "Lista Mayorista", 200000, "Recibe de mañana", "si"],
  exportRows: clientsCsvRows,
  plan: planClientImport,
  apply: applyClientImport,
};

/** Importar la cartera de clientes desde una planilla. */
export function ImportClientsModal({ onClose }: { onClose: () => void }) {
  return <CsvImportModal config={CONFIG} onClose={onClose} />;
}
