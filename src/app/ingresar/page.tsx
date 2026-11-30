"use client";

import { ArrowLeft, Building2, ChevronRight, Database, LogOut, Sparkles, UserPlus } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Button, Field, Input, cx } from "@/components/ui/primitives";
import { createEmptyDatabase, createSeedDatabase } from "@/lib/data/seed";
import { myCompanies, uploadInitial, type Membership } from "@/lib/cloud/repository";
import { BASE_PATH, CLOUD_ENABLED, absoluteUrl, cloudError, enterCloud, supabase } from "@/lib/cloud/supabase";
import { norm } from "@/lib/utils/id";
import { ROLE_LABEL as ROLE_NAME, type Role } from "@/lib/cloud/roles";

/** Invitación pendiente: se guarda para que sobreviva a la confirmación del email. */
const INVITE_KEY = "dc-invitacion";

interface InviteInfo {
  company_name: string;
  email: string;
  role: Role;
  vigente: boolean;
}

function readInviteToken(): string | null {
  if (typeof window === "undefined") return null;
  const fromUrl = new URLSearchParams(window.location.search).get("invitacion");
  if (fromUrl) window.localStorage.setItem(INVITE_KEY, fromUrl);
  return fromUrl || window.localStorage.getItem(INVITE_KEY);
}

type Stage = "cargando" | "ingreso" | "confirmar" | "elegir" | "crear";

const ROLE_LABEL: Record<Membership["role"], string> = { dueno: "Dueño", administracion: "Administración", deposito: "Depósito", chofer: "Chofer" };

function goToPanel(companyId: string) {
  enterCloud(companyId);
  window.location.assign(`${BASE_PATH}/admin/`);
}

function slugFrom(name: string) {
  const base = norm(name).replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "distribuidora";
  return `${base}-${Math.random().toString(36).slice(2, 6)}`;
}

export default function Ingresar() {
  const [stage, setStage] = useState<Stage>("cargando");
  const [email, setEmail] = useState("");
  const [userEmail, setUserEmail] = useState("");
  const [password, setPassword] = useState("");
  const [creating, setCreating] = useState(() => typeof window !== "undefined" && new URLSearchParams(window.location.search).has("crear"));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [companies, setCompanies] = useState<Membership[]>([]);
  const [name, setName] = useState("");
  const [sample, setSample] = useState(false);
  const [inviteToken] = useState(readInviteToken);
  const [invite, setInvite] = useState<InviteInfo | null>(null);

  // Qué invitación trae el enlace (se puede ver sin cuenta).
  useEffect(() => {
    if (!CLOUD_ENABLED || !inviteToken) return;
    supabase()
      .rpc("ver_invitacion", { p_token: inviteToken })
      .then(({ data }) => {
        const info = (data as InviteInfo[] | null)?.[0];
        if (!info || !info.vigente) {
          window.localStorage.removeItem(INVITE_KEY);
          if (info) setError("Esta invitación ya se usó o venció. Pedile una nueva al dueño de la distribuidora.");
          return;
        }
        setInvite(info);
        setEmail((e) => e || info.email);
        setCreating(true);
      });
  }, [inviteToken]);

  /** Con sesión: acepta la invitación pendiente, o va directo al panel si tiene una sola distribuidora. */
  const afterLogin = useCallback(async () => {
    const pendingInvite = window.localStorage.getItem(INVITE_KEY);
    if (pendingInvite) {
      const { data, error } = await supabase().rpc("aceptar_invitacion", { p_token: pendingInvite });
      if (!error) {
        window.localStorage.removeItem(INVITE_KEY);
        goToPanel(data as string);
        return;
      }
      // Con otro email no se borra: puede salir e ingresar con el correcto.
      if (!/ingresá con ese email/.test(error.message)) window.localStorage.removeItem(INVITE_KEY);
      setError(cloudError(error));
    }
    const list = await myCompanies();
    setCompanies(list);
    if (list.length === 1) goToPanel(list[0].companyId);
    else setStage(list.length ? "elegir" : "crear");
  }, []);

  useEffect(() => {
    if (!CLOUD_ENABLED) return;
    (async () => {
      try {
        const { data } = await supabase().auth.getSession();
        const user = data.session?.user;
        if (user && !user.is_anonymous) {
          setUserEmail(user.email ?? "");
          await afterLogin();
        } else setStage("ingreso");
      } catch (e) {
        setError(cloudError(e));
        setStage("ingreso");
      }
    })();
  }, [afterLogin]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    if (!email.trim() || password.length < 6) {
      setError(password.length < 6 ? "La contraseña tiene que tener al menos 6 caracteres" : "Escribí tu email");
      return;
    }
    setBusy(true);
    try {
      const sb = supabase();
      if (creating) {
        const back = inviteToken ? `/ingresar/?invitacion=${inviteToken}` : "/ingresar/";
        const { data, error } = await sb.auth.signUp({ email: email.trim(), password, options: { emailRedirectTo: absoluteUrl(back) } });
        if (error) throw error;
        if (!data.session) {
          setStage("confirmar");
          return;
        }
        setUserEmail(data.user?.email ?? email.trim());
      } else {
        const { data, error } = await sb.auth.signInWithPassword({ email: email.trim(), password });
        if (error) throw error;
        setUserEmail(data.user.email ?? email.trim());
      }
      await afterLogin();
    } catch (err) {
      setError(cloudError(err));
    } finally {
      setBusy(false);
    }
  };

  const createCompany = async (e: React.FormEvent) => {
    e.preventDefault();
    const n = name.trim();
    if (n.length < 2) {
      setError("Escribí el nombre de tu distribuidora");
      return;
    }
    setError("");
    setBusy(true);
    try {
      const sb = supabase();
      const { data: companyId, error } = await sb.rpc("crear_distribuidora", { p_name: n, p_slug: slugFrom(n) });
      if (error) throw error;
      const db = sample
        ? createSeedDatabase()
        : createEmptyDatabase({ businessName: n, address: "", phone: "", email: userEmail, contactName: "", whatsapp: "" });
      // Con ejemplos, los productos y clientes son de muestra, pero el contacto es el tuyo:
      // los comercios nunca ven el teléfono ni el email de la demo.
      if (sample) Object.assign(db.settings, { address: "", phone: "", whatsapp: "", contactName: "", email: userEmail });
      db.settings.businessName = n;
      if (!sample) db.settings.orders.nextOrderNumber = 1001;
      await uploadInitial(companyId as string, db);
      goToPanel(companyId as string);
    } catch (err) {
      setError(cloudError(err));
      setBusy(false);
    }
  };

  const signOut = async () => {
    await supabase().auth.signOut();
    setUserEmail("");
    setStage("ingreso");
  };

  return (
    <main className="min-h-screen bg-surface-2">
      <div className="mx-auto max-w-md px-5 py-10">
        <Link href="/" className="mb-8 inline-flex items-center gap-1 text-[13px] text-ink-3 hover:text-ink">
          <ArrowLeft className="h-3.5 w-3.5" /> Inicio
        </Link>
        <div className="flex items-center gap-3">
          <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-navy text-white">
            <Building2 className="h-5 w-5" />
          </span>
          <div>
            <p className="text-lg font-semibold">Panel de la distribuidora</p>
            <p className="text-[13px] text-ink-3">Pedidos, precios, stock, reparto y cobranza</p>
          </div>
        </div>

        {invite && (stage === "ingreso" || stage === "confirmar") && (
          <div className="mt-8 flex gap-3 rounded-xl border border-accent-line bg-accent-soft px-4 py-3 text-[13px] text-ink-2">
            <UserPlus className="mt-0.5 h-4 w-4 shrink-0 text-accent" />
            <p>
              Te invitaron al equipo de <b className="text-ink">{invite.company_name}</b> como <b className="text-ink">{ROLE_NAME[invite.role]}</b>. Creá tu cuenta (o ingresá si ya
              tenés) con <b className="text-ink">{invite.email}</b>.
            </p>
          </div>
        )}
        <div className={cx("rounded-xl border border-line bg-surface p-5 shadow-[var(--shadow-card)]", invite && (stage === "ingreso" || stage === "confirmar") ? "mt-4" : "mt-8")}>
          {!CLOUD_ENABLED ? (
            <div className="space-y-3 text-sm">
              <p className="font-medium">El ingreso con cuenta todavía no está habilitado en esta publicación.</p>
              <p className="text-ink-3">Mientras tanto podés recorrer la demo con datos de ejemplo.</p>
              <Link href="/demo" className="inline-flex h-9 items-center rounded-lg bg-accent px-4 font-medium text-white">
                Ver la demo
              </Link>
            </div>
          ) : stage === "cargando" ? (
            <p className="flex items-center gap-2 text-sm text-ink-3">
              <span className="h-4 w-4 animate-spin rounded-full border-2 border-line border-t-accent" /> Verificando tu sesión…
            </p>
          ) : stage === "confirmar" ? (
            <div className="space-y-2 text-sm">
              <p className="font-medium">Revisá tu email</p>
              <p className="text-ink-3">
                Te mandamos un enlace a <b>{email}</b> para confirmar la cuenta. Abrilo desde este mismo dispositivo y volvés acá para crear tu distribuidora.
              </p>
            </div>
          ) : stage === "ingreso" ? (
            <form onSubmit={submit} className="space-y-4" noValidate>
              <div className="grid grid-cols-2 rounded-lg bg-surface-3 p-1 text-sm">
                {[
                  { v: false, l: "Ingresar" },
                  { v: true, l: "Crear cuenta" },
                ].map((t) => (
                  <button
                    key={t.l}
                    type="button"
                    onClick={() => {
                      setCreating(t.v);
                      setError("");
                    }}
                    className={cx("h-8 rounded-md font-medium", creating === t.v ? "bg-surface text-ink shadow-sm" : "text-ink-3")}
                  >
                    {t.l}
                  </button>
                ))}
              </div>
              <Field label="Email">
                <Input type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} autoFocus />
              </Field>
              <Field label="Contraseña" hint={creating ? "Al menos 6 caracteres" : undefined}>
                <Input type="password" autoComplete={creating ? "new-password" : "current-password"} value={password} onChange={(e) => setPassword(e.target.value)} />
              </Field>
              {error && <p className="rounded-lg bg-bad-soft px-3 py-2 text-[13px] text-bad">{error}</p>}
              <Button type="submit" variant="primary" className="w-full" disabled={busy}>
                {busy ? "Un momento…" : creating ? "Crear cuenta" : "Ingresar"}
              </Button>
              <p className="text-center text-[12px] text-ink-3">
                ¿Sos un comercio? Entrá con el enlace que te mandó tu distribuidora.
              </p>
            </form>
          ) : stage === "elegir" ? (
            <div>
              {error && <p className="mb-3 rounded-lg bg-bad-soft px-3 py-2 text-[13px] text-bad">{error}</p>}
              <p className="mb-3 text-sm font-medium">¿Con qué distribuidora querés trabajar?</p>
              <ul className="overflow-hidden rounded-lg border border-line">
                {companies.map((c) => (
                  <li key={c.companyId} className="border-b border-line-2 last:border-0">
                    <button onClick={() => goToPanel(c.companyId)} className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-surface-2">
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium">{c.companyName}</span>
                        <span className="block text-[12px] text-ink-3">{ROLE_LABEL[c.role]}</span>
                      </span>
                      <ChevronRight className="h-4 w-4 text-ink-4" />
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            <form onSubmit={createCompany} className="space-y-4" noValidate>
              <div>
                <p className="text-sm font-medium">Creá tu distribuidora</p>
                <p className="mt-0.5 text-[13px] text-ink-3">Sus datos los ven solo vos y las personas que sumes a tu equipo.</p>
              </div>
              <Field label="Nombre de la distribuidora">
                <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Ej.: Distribuidora del Oeste" autoFocus />
              </Field>
              <div className="grid gap-2">
                {[
                  { v: false, icon: Database, t: "Vacía (recomendado)", d: "Te guiamos para cargar o importar desde Excel tus productos y clientes." },
                  { v: true, icon: Sparkles, t: "Con datos de ejemplo", d: "Productos, clientes y pedidos de muestra para probar. Los borrás con un botón cuando quieras." },
                ].map((o) => (
                  <button
                    key={o.t}
                    type="button"
                    onClick={() => setSample(o.v)}
                    className={cx("flex gap-3 rounded-lg border p-3 text-left", sample === o.v ? "border-accent bg-accent-soft" : "border-line hover:bg-surface-2")}
                  >
                    <o.icon className={cx("mt-0.5 h-4 w-4 shrink-0", sample === o.v ? "text-accent" : "text-ink-4")} />
                    <span>
                      <span className="block text-sm font-medium">{o.t}</span>
                      <span className="block text-[12px] text-ink-3">{o.d}</span>
                    </span>
                  </button>
                ))}
              </div>
              {error && <p className="rounded-lg bg-bad-soft px-3 py-2 text-[13px] text-bad">{error}</p>}
              <Button type="submit" variant="primary" className="w-full" disabled={busy}>
                {busy ? "Creando…" : "Crear y entrar al panel"}
              </Button>
            </form>
          )}
        </div>

        {CLOUD_ENABLED && userEmail && (stage === "elegir" || stage === "crear") && (
          <p className="mt-4 flex items-center justify-center gap-2 text-[12px] text-ink-3">
            Sesión de {userEmail} ·
            <button onClick={signOut} className="inline-flex items-center gap-1 font-medium text-ink-2 hover:text-ink">
              <LogOut className="h-3 w-3" /> Salir
            </button>
          </p>
        )}
      </div>
    </main>
  );
}
