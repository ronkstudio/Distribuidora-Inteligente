"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { Database, Settings } from "../domain/types.ts";
import { LocalStorageRepository, type DataRepository } from "../data/repository.ts";
import { useToast } from "@/components/ui/Toast";
import { applySavedRevs, rowsFromDb, type Revs, type Rows } from "../cloud/mapping.ts";
import { AccountBlockedError, fetchDataVersion, loadCompany, myCompanies, saveChanges, type Membership } from "../cloud/repository.ts";
import { cloudError, savedCompany, supabase, enterCloud } from "../cloud/supabase.ts";

/** Datos de la cuenta cuando el panel trabaja contra Supabase. */
export interface CloudInfo {
  companyId: string;
  companyName: string;
  role: Membership["role"];
  email: string;
  /** Cambios todavía no confirmados por el servidor. */
  pending: number;
  signOut: () => Promise<void>;
  /** Vuelve a leer todo del servidor. */
  reload: () => Promise<void>;
}

interface StoreCtx {
  db: Database;
  /**
   * Ejecuta una mutación sobre una copia de la base, la persiste y actualiza la UI.
   * Devuelve el resultado de `fn` (o `true` si `fn` no devuelve nada), y `undefined` si falló
   * (el error se muestra como aviso). Así `if (mutate(...))` siempre distingue éxito de error.
   * Con datos en la nube, la pantalla se actualiza al instante y el guardado sigue en segundo
   * plano; si el servidor lo rechaza, se avisa y se recargan los datos guardados.
   */
  mutate: <T>(fn: (draft: Database) => T, successMessage?: string) => MutateResult<T> | undefined;
  reset: () => void;
  /** Reemplaza todos los datos por un respaldo ya validado (ver parseBackup). */
  restore: (db: Database) => void;
  repo: DataRepository | null;
  /** Presente solo con datos en la nube. */
  cloud: CloudInfo | null;
}

export type MutateResult<T> = [T] extends [void] ? true : T;

const Ctx = createContext<StoreCtx | null>(null);

function Loading({ text = "Cargando datos…" }: { text?: string }) {
  return (
    <div className="flex min-h-screen items-center justify-center bg-surface-2 text-sm text-ink-3">
      <div className="flex items-center gap-3">
        <span className="h-4 w-4 animate-spin rounded-full border-2 border-line border-t-accent" />
        {text}
      </div>
    </div>
  );
}

/* =============================== Demo (navegador) =============================== */

export function StoreProvider({ children }: { children: React.ReactNode }) {
  const repoRef = useRef<LocalStorageRepository | null>(null);
  const [db, setDb] = useState<Database | null>(null);
  const dbRef = useRef<Database | null>(null);
  const toast = useToast();

  useEffect(() => {
    const repo = new LocalStorageRepository();
    repoRef.current = repo;
    const loaded = repo.load();
    dbRef.current = loaded;
    setDb(loaded);
    // Sincroniza admin ↔ portal abiertos en distintas pestañas.
    return repo.subscribe((next) => {
      dbRef.current = next;
      setDb(next);
    });
  }, []);

  const mutate = useCallback(
    <T,>(fn: (draft: Database) => T, successMessage?: string): MutateResult<T> | undefined => {
      const repo = repoRef.current;
      const current = dbRef.current;
      if (!repo || !current) return undefined;
      const draft = structuredClone(current);
      try {
        const result = fn(draft);
        repo.save(draft);
        dbRef.current = draft;
        setDb(draft);
        if (successMessage) toast.success(successMessage);
        return (result === undefined ? true : result) as MutateResult<T>;
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "Ocurrió un error inesperado");
        return undefined;
      }
    },
    [toast],
  );

  const reset = useCallback(() => {
    const repo = repoRef.current;
    if (!repo) return;
    const fresh = repo.reset();
    dbRef.current = fresh;
    setDb(fresh);
    toast.success("Datos de demostración restaurados");
  }, [toast]);

  const restore = useCallback(
    (next: Database) => {
      const repo = repoRef.current;
      if (!repo) return;
      try {
        repo.save(next);
        dbRef.current = next;
        setDb(next);
        toast.success("Respaldo restaurado");
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "No se pudo restaurar el respaldo");
      }
    },
    [toast],
  );

  const value = useMemo(() => (db && repoRef.current ? { db, mutate, reset, restore, repo: repoRef.current, cloud: null } : null), [db, mutate, reset, restore]);

  if (!value) return <Loading />;
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

/* =============================== Nube (Supabase) =============================== */

const REFRESH_MS = 20_000;

export function CloudStoreProvider({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const toast = useToast();
  const [db, setDb] = useState<Database | null>(null);
  const [info, setInfo] = useState<Omit<CloudInfo, "pending" | "signOut" | "reload"> | null>(null);
  const [pending, setPending] = useState(0);
  const [fatal, setFatal] = useState<string | null>(null);
  const [blocked, setBlocked] = useState<AccountBlockedError | null>(null);
  const dbRef = useRef<Database | null>(null);
  /** Última foto confirmada por el servidor, con la versión de cada fila. */
  const snapshot = useRef<{ rows: Rows; settings: Settings; revs: Revs } | null>(null);
  /** data_version de la distribuidora que refleja la pantalla. */
  const versionRef = useRef<number | null>(null);
  const queue = useRef<Promise<void>>(Promise.resolve());
  const pendingRef = useRef(0);
  /** Sube cuando falla un guardado: los cambios encolados antes de recargar se descartan. */
  const generation = useRef(0);
  const companyRef = useRef<string | null>(null);

  const setBoth = useCallback((next: Database) => {
    dbRef.current = next;
    setDb(next);
  }, []);

  const reload = useCallback(async () => {
    const cid = companyRef.current;
    if (!cid) return;
    const fresh = await loadCompany(cid);
    snapshot.current = { rows: fresh.rows, settings: structuredClone(fresh.db.settings), revs: fresh.revs };
    versionRef.current = fresh.dataVersion;
    setBoth(fresh.db);
  }, [setBoth]);

  // Sesión, distribuidora y carga inicial.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const sb = supabase();
        const { data } = await sb.auth.getSession();
        const user = data.session?.user;
        if (!user || user.is_anonymous) {
          router.replace("/ingresar/");
          return;
        }
        const companies = await myCompanies();
        const chosen = companies.find((c) => c.companyId === savedCompany()) ?? companies[0];
        if (!chosen) {
          router.replace("/ingresar/");
          return;
        }
        enterCloud(chosen.companyId);
        companyRef.current = chosen.companyId;
        const loaded = await loadCompany(chosen.companyId);
        if (cancelled) return;
        snapshot.current = { rows: loaded.rows, settings: structuredClone(loaded.db.settings), revs: loaded.revs };
        versionRef.current = loaded.dataVersion;
        setInfo({ companyId: chosen.companyId, companyName: chosen.companyName, role: chosen.role, email: user.email ?? "" });
        setBoth(loaded.db);
      } catch (e) {
        if (cancelled) return;
        if (e instanceof AccountBlockedError) setBlocked(e);
        else setFatal(cloudError(e));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [router, setBoth]);

  /** Envía al servidor lo que cambió respecto de la última foto guardada, todo junto. */
  const flush = useCallback(
    (draft: Database) => {
      const gen = generation.current;
      pendingRef.current++;
      setPending(pendingRef.current);
      queue.current = queue.current.then(async () => {
        const cid = companyRef.current;
        const snap = snapshot.current;
        try {
          // Un guardado anterior falló y se recargó: este cambio se armó sobre datos viejos.
          if (gen !== generation.current || !cid || !snap) return;
          const next = rowsFromDb(draft, cid);
          const res = await saveChanges(cid, snap.rows, next, snap.settings, draft.settings, snap.revs, versionRef.current);
          if (!res) return;
          snapshot.current = { rows: next, settings: structuredClone(draft.settings), revs: applySavedRevs(snap.revs, res) };
          versionRef.current = Number(res.data_version);

          // La base asigna el número definitivo de los pedidos nuevos.
          const cur = dbRef.current!;
          const renumbered = Object.entries(res.numbers ?? {}).filter(([id, num]) => cur.orders.find((o) => o.id === id)?.number !== num);
          if (renumbered.length || res.next_order_number > cur.settings.orders.nextOrderNumber) {
            const patched = structuredClone(cur);
            for (const [id, num] of renumbered) {
              const o = patched.orders.find((x) => x.id === id);
              if (o) o.number = num;
            }
            patched.settings.orders.nextOrderNumber = Math.max(patched.settings.orders.nextOrderNumber, res.next_order_number);
            const snapOrders = snapshot.current.rows.orders;
            for (const [id, num] of renumbered) {
              const r = snapOrders.find((x) => x.id === id);
              if (r) r.number = num;
            }
            snapshot.current.settings.orders.nextOrderNumber = patched.settings.orders.nextOrderNumber;
            setBoth(patched);
            if (renumbered.length) toast.info("Se cargó otro pedido al mismo tiempo: el número de tu pedido se ajustó");
          }
          // Alguien más guardó en el medio: se trae lo nuevo cuando no quede nada por guardar.
          if (res.others_changed) versionRef.current = -1;
        } catch (e) {
          generation.current++;
          try {
            await reload();
          } catch {
            /* sin conexión: queda la versión en pantalla */
          }
          // Lo que se cambió mientras se recargaba se armó sobre la pantalla vieja: se descarta.
          generation.current++;
          const conflict = (e as { code?: string })?.code === "DI409";
          toast.error(
            conflict
              ? "Otra persona cambió estos datos mientras los editabas. Se cargó la versión actual: revisá y volvé a hacer el cambio."
              : `No se pudo guardar el último cambio: ${cloudError(e)}. Se recargaron los datos guardados.`,
          );
        } finally {
          pendingRef.current--;
          setPending(pendingRef.current);
        }
      });
    },
    [reload, setBoth, toast],
  );

  const mutate = useCallback(
    <T,>(fn: (draft: Database) => T, successMessage?: string): MutateResult<T> | undefined => {
      const current = dbRef.current;
      if (!current) return undefined;
      const draft = structuredClone(current);
      try {
        const result = fn(draft);
        setBoth(draft);
        flush(draft);
        if (successMessage) toast.success(successMessage);
        return (result === undefined ? true : result) as MutateResult<T>;
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "Ocurrió un error inesperado");
        return undefined;
      }
    },
    [flush, setBoth, toast],
  );

  // Cambios de otras personas del equipo y pedidos del portal: se mira un solo número
  // cada 20 s y al volver a la pestaña; si cambió, se recarga todo.
  useEffect(() => {
    if (!info) return;
    let busy = false;
    const refresh = async () => {
      if (busy || pendingRef.current > 0 || document.visibilityState !== "visible") return;
      busy = true;
      try {
        const v = await fetchDataVersion(info.companyId);
        if (v === versionRef.current || pendingRef.current > 0) return;
        const gen = generation.current;
        const fresh = await loadCompany(info.companyId);
        // Si mientras tanto se empezó a guardar algo, esta lectura ya no sirve.
        if (pendingRef.current > 0 || gen !== generation.current) return;
        snapshot.current = { rows: fresh.rows, settings: structuredClone(fresh.db.settings), revs: fresh.revs };
        versionRef.current = fresh.dataVersion;
        setBoth(fresh.db);
      } catch (e) {
        if (e instanceof AccountBlockedError) setBlocked(e);
        /* si no, se reintenta en el próximo ciclo */
      } finally {
        busy = false;
      }
    };
    const timer = window.setInterval(refresh, REFRESH_MS);
    const onVisible = () => document.visibilityState === "visible" && refresh();
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", refresh);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", refresh);
    };
  }, [info, setBoth]);

  // No cerrar la pestaña con cambios sin guardar.
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (pendingRef.current > 0) e.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, []);

  const signOut = useCallback(async () => {
    await queue.current;
    sessionStorage.removeItem("dc-plataforma");
    await supabase().auth.signOut();
    window.location.replace(`${process.env.NEXT_PUBLIC_BASE_PATH ?? ""}/ingresar/`);
  }, []);

  /** Recarga todo desde el servidor (después de una acción que se hizo directo en la base). */
  const reloadNow = useCallback(async () => {
    await queue.current;
    generation.current++;
    await reload();
    generation.current++;
  }, [reload]);

  const unavailable = useCallback(() => toast.error("No disponible con datos en la nube"), [toast]);

  const value = useMemo(
    () => (db && info ? { db, mutate, reset: unavailable, restore: unavailable, repo: null, cloud: { ...info, pending, signOut, reload: reloadNow } } : null),
    [db, info, mutate, unavailable, pending, signOut, reloadNow],
  );

  if (blocked) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-surface-2 p-6 text-center">
        <span className="flex h-11 w-11 items-center justify-center rounded-full bg-warn-soft text-xl text-warn">!</span>
        <p className="text-base font-semibold">{blocked.status === "baja" ? "Esta cuenta está dada de baja" : "Esta cuenta está suspendida"}</p>
        <p className="max-w-md text-sm text-ink-3">
          Mientras tanto no se puede usar el panel y tus clientes no pueden hacer pedidos por la tienda. Tus datos siguen guardados y vuelven tal cual en cuanto se reactive la cuenta.
          Para reactivarla, comunicate con quien te dio de alta en Distribuidora Inteligente.
        </p>
        <div className="mt-2 flex gap-2">
          <button onClick={() => window.location.reload()} className="h-9 rounded-lg bg-accent px-4 text-sm font-medium text-white">
            Volver a intentar
          </button>
          <button
            onClick={async () => {
              sessionStorage.removeItem("dc-plataforma");
              await supabase().auth.signOut();
              window.location.replace(`${process.env.NEXT_PUBLIC_BASE_PATH ?? ""}/ingresar/`);
            }}
            className="h-9 rounded-lg border border-line bg-surface px-4 text-sm font-medium text-ink-2"
          >
            Cerrar sesión
          </button>
        </div>
      </div>
    );
  }
  if (fatal) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-surface-2 p-6 text-center">
        <p className="text-base font-semibold">No se pudieron cargar los datos</p>
        <p className="max-w-md text-sm text-ink-3">{fatal}</p>
        <button onClick={() => window.location.reload()} className="mt-2 h-9 rounded-lg bg-accent px-4 text-sm font-medium text-white">
          Reintentar
        </button>
      </div>
    );
  }
  if (!value) return <Loading text="Cargando tu distribuidora…" />;
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

/* ============== Datos fijos (portal del comercio con datos en la nube) ============== */

/** Expone una base de solo lectura (armada desde el servidor) a componentes que usan useDb(). */
export function StaticStore({ db, children }: { db: Database; children: React.ReactNode }) {
  const toast = useToast();
  const value = useMemo<StoreCtx>(
    () => ({
      db,
      mutate: () => {
        toast.error("Acción no disponible");
        return undefined;
      },
      reset: () => {},
      restore: () => {},
      repo: null,
      cloud: null,
    }),
    [db, toast],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useStore() {
  const v = useContext(Ctx);
  if (!v) throw new Error("useStore fuera de StoreProvider");
  return v;
}

export const useDb = () => useStore().db;
export const useCloud = () => useStore().cloud;
