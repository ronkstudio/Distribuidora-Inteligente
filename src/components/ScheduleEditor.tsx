"use client";

import { Copy, Plus, X } from "lucide-react";
import { WEEK_DAYS, scheduleErrors, type WeekSchedule } from "@/lib/services/schedule";
import { cx } from "./ui/primitives";

const timeInput = "h-9 w-[92px] rounded-lg border border-line bg-surface px-2 text-sm tabular focus:border-accent focus:outline-none";

/** Horario de atención: lunes a domingo, abierto o cerrado, con horario cortado opcional. */
export function ScheduleEditor({ value, onChange }: { value: WeekSchedule; onChange: (v: WeekSchedule) => void }) {
  const errors = scheduleErrors(value);
  const setDay = (i: number, fn: (d: WeekSchedule[number]) => WeekSchedule[number]) => onChange(value.map((d, k) => (k === i ? fn(structuredClone(d)) : d)));
  const copyMonday = () => onChange(value.map((d, k) => (k > 0 && k < 5 ? structuredClone(value[0]) : d)));

  return (
    <div className="rounded-xl border border-line">
      <ul className="divide-y divide-line-2">
        {value.map((d, i) => (
          <li key={WEEK_DAYS[i]} className="flex flex-col gap-2 px-3 py-2.5 sm:flex-row sm:items-start">
            <div className="flex items-center gap-3 sm:w-48 sm:pt-1">
              <span className="w-20 text-sm font-medium">{WEEK_DAYS[i]}</span>
              <div className="inline-flex rounded-lg border border-line p-0.5 text-[12px]" role="radiogroup" aria-label={`${WEEK_DAYS[i]}: abierto o cerrado`}>
                {[
                  { v: true, l: "Abierto" },
                  { v: false, l: "Cerrado" },
                ].map((o) => (
                  <button
                    key={o.l}
                    type="button"
                    role="radio"
                    aria-checked={d.open === o.v}
                    onClick={() => setDay(i, (x) => ({ open: o.v, ranges: o.v && x.ranges.length === 0 ? [{ from: "08:00", to: "17:00" }] : x.ranges }))}
                    className={cx("rounded-md px-2.5 py-1 font-medium", d.open === o.v ? (o.v ? "bg-ok-soft text-ok" : "bg-surface-3 text-ink-2") : "text-ink-3 hover:text-ink-2")}
                  >
                    {o.l}
                  </button>
                ))}
              </div>
            </div>
            {d.open ? (
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  {d.ranges.map((r, k) => (
                    <div key={k} className="flex items-center gap-1.5">
                      {k === 1 && <span className="px-1 text-[13px] text-ink-3">y de</span>}
                      <input type="time" step={900} value={r.from} onChange={(e) => setDay(i, (x) => ((x.ranges[k].from = e.target.value), x))} className={timeInput} aria-label={`${WEEK_DAYS[i]}: abre`} />
                      <span className="text-[13px] text-ink-3">a</span>
                      <input type="time" step={900} value={r.to} onChange={(e) => setDay(i, (x) => ((x.ranges[k].to = e.target.value), x))} className={timeInput} aria-label={`${WEEK_DAYS[i]}: cierra`} />
                      {k === 1 && (
                        <button type="button" onClick={() => setDay(i, (x) => ((x.ranges = x.ranges.slice(0, 1)), x))} className="rounded-md p-1 text-ink-4 hover:bg-surface-3 hover:text-ink-2" aria-label="Quitar segundo horario">
                          <X className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                  ))}
                  {d.ranges.length === 1 && (
                    <button
                      type="button"
                      onClick={() => setDay(i, (x) => ((x.ranges = [{ from: x.ranges[0].from, to: x.ranges[0].to < "13:00" ? x.ranges[0].to : "13:00" }, { from: "16:00", to: x.ranges[0].to > "16:00" ? x.ranges[0].to : "20:00" }]), x))}
                      className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[12px] font-medium text-accent hover:bg-accent-soft"
                    >
                      <Plus className="h-3.5 w-3.5" /> Cierra y vuelve a abrir
                    </button>
                  )}
                </div>
                {errors[i] && <p className="mt-1 text-[12px] text-bad">{errors[i]}</p>}
              </div>
            ) : (
              <p className="flex-1 text-sm text-ink-3 sm:pt-1.5">No atiende</p>
            )}
          </li>
        ))}
      </ul>
      <div className="border-t border-line-2 px-3 py-2">
        <button type="button" onClick={copyMonday} className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-[12px] font-medium text-ink-2 hover:bg-surface-3">
          <Copy className="h-3.5 w-3.5" /> Copiar el horario del lunes a martes, miércoles, jueves y viernes
        </button>
      </div>
    </div>
  );
}
