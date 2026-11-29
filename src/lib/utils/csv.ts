/**
 * CSV compatible con Excel en español (Argentina):
 * separador ";", coma decimal y BOM UTF-8 para que respete los acentos.
 */
export type CsvValue = string | number | null | undefined;

function cell(v: CsvValue) {
  if (v === null || v === undefined) return "";
  const s = typeof v === "number" ? String(Math.round(v * 100) / 100).replace(".", ",") : v;
  return /[";\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCSV(headers: string[], rows: CsvValue[][]) {
  return "﻿" + [headers, ...rows].map((r) => r.map(cell).join(";")).join("\r\n");
}

export function downloadCSV(filename: string, headers: string[], rows: CsvValue[][]) {
  const blob = new Blob([toCSV(headers, rows)], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
