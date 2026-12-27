"use client";

/* eslint-disable @next/next/no-img-element */

/**
 * Panel HESG: materiales, ajustes, ensayo y registro de una guía gratuita.
 * Usa las API de OpenReply; los envíos los hace el trabajador de siempre.
 */

import { useCallback, useEffect, useState } from "react";
import {
  BOTON_SEGUIR, CAMPANAS, MAX_SEGUIR, TEXTO_SEGUIR, PALABRA_PRUEBA, leerAjustes, modoDe, paraGuardar, revisar, simular,
  type Ajustes, type Campana, type Modo,
} from "@/lib/hesg/campana";

interface Guardada {
  id: string; name: string; goal: string | null; keywords: string[]; dmMessage: string;
  publicReplyMessage: string | null; postId: string | null; postUrl: string | null; requireFollow: boolean; followPromptMessage: string | null; isActive: boolean;
}
interface Registro {
  id: string; automationId: string; commenterName: string | null; commentText: string; status: string;
  errorMessage: string | null; publicReplySentAt: string | null; publicReplyError: string | null;
  createdAt: string; dmSentAt: string | null;
}
interface Post { id: string; caption?: string; media_type: string; thumbnail_url?: string; media_url?: string; permalink?: string; timestamp: string }
type Salud = { status: string; checks: Record<string, { status?: string; healthy?: boolean }> };

const ESTADOS: Record<string, string> = {
  SENT: "Enviado", FAILED: "Error", PENDING: "En espera", SKIPPED_DEDUP: "Repetido, no enviado",
  SKIPPED_RATE_LIMIT: "Esperando por límite", SKIPPED_PLAN_LIMIT: "Límite mensual", SKIPPED_NO_MATCH: "No coincide",
};
const MODOS: { id: Modo; titulo: string; texto: string }[] = [
  { id: "apagada", titulo: "Apagada", texto: "No responde a nadie." },
  { id: "pruebas", titulo: "Pruebas", texto: `Solo responde a la palabra ${PALABRA_PRUEBA}.` },
  { id: "activa", titulo: "En marcha", texto: "Responde a tu palabra clave." },
];
const campo = "w-full rounded border border-border bg-background px-3 py-2 text-sm";
const boton = "rounded border border-border bg-background px-4 py-2 text-sm font-medium hover:bg-surface-hover disabled:opacity-50";

async function pedir<T>(url: string, init?: RequestInit): Promise<T> {
  const r = await fetch(url, { cache: "no-store", ...init });
  const j = await r.json().catch(() => null);
  if (!r.ok || !j?.success) throw new Error(j?.error ?? `Error ${r.status}`);
  return j.data as T;
}

export default function PanelHesg() {
  const [id, setId] = useState<string>(CAMPANAS[0].id);
  const campana = CAMPANAS.find((c) => c.id === id) ?? CAMPANAS[0];
  return (
    <div className="mx-auto max-w-6xl space-y-6">
      {CAMPANAS.length > 1 && (
        <select aria-label="Campaña" className={campo} value={id} onChange={(e) => setId(e.target.value)}>
          {CAMPANAS.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
        </select>
      )}
      <Panel key={campana.id} campana={campana} />
    </div>
  );
}

function Panel({ campana }: { campana: Campana }) {
  const [guardada, setGuardada] = useState<Guardada | null>(null);
  const [ajustes, setAjustes] = useState<Ajustes | null>(null);
  const [registros, setRegistros] = useState<Registro[]>([]);
  const [salud, setSalud] = useState<Salud | null>(null);
  const [posts, setPosts] = useState<Post[] | null>(null);
  const [avisos, setAvisos] = useState<string[]>([]);
  const [hecho, setHecho] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [ensayo, setEnsayo] = useState("Quiero la guia!!");
  const [vista, setVista] = useState<"comentarios" | "mensajes" | "errores">("comentarios");
  const modo = modoDe(guardada);
  const reel = posts?.find((p) => p.id === ajustes?.postId && p.media_type === "VIDEO");

  const cargar = useCallback(async () => {
    const [lista, logs] = await Promise.all([
      pedir<Guardada[]>("/api/automations"),
      pedir<{ logs: Registro[] }>("/api/logs?limit=50"),
    ]);
    const mia = lista.find((c) => c.name === campana.nombre) ?? null;
    setGuardada(mia);
    setRegistros(mia ? logs.logs.filter((l) => l.automationId === mia.id) : []);
    return mia;
  }, [campana]);

  useEffect(() => {
    const espera = window.setTimeout(() => void cargar()
      .then((mia) => setAjustes(mia ? leerAjustes(mia) : {
        palabra: campana.palabra, privado: campana.privado, publico: campana.publico,
        enlace: window.location.origin + campana.guia, postId: null, postUrl: null,
        soloSeguidores: true, avisoSeguir: TEXTO_SEGUIR,
      }))
      .catch((e: Error) => setAvisos([`No se han podido leer los datos: ${e.message}`])), 0);
    fetch("/api/health", { cache: "no-store" }).then((r) => r.json()).then(setSalud).catch(() => setSalud(null));
    pedir<Post[]>("/api/instagram/posts?limit=25").then(setPosts).catch(() => setPosts([]));
    return () => window.clearTimeout(espera);
  }, [cargar, campana]);

  async function guardar(nuevo: Modo) {
    if (!ajustes) return;
    setHecho("");
    const fallos = revisar(ajustes);
    // Para apagar no se exige nada: siempre tiene que poder pararse.
    if (nuevo === "apagada" && guardada && modo !== "apagada") {
      return enviar(`/api/automations?id=${guardada.id}`, "PATCH", { isActive: false }, "Automatización apagada.");
    }
    if (fallos.length) return setAvisos(fallos);
    if (nuevo === "activa" && modo !== "activa" &&
      !window.confirm(`Se pondrá en marcha. Cada persona que comente «${ajustes.palabra}» recibirá un mensaje privado real desde tu cuenta. ¿Continuar?`)) return;
    const cuerpo = paraGuardar(ajustes, nuevo);
    const texto = nuevo === "activa" ? "Guardado. La automatización está en marcha."
      : nuevo === "pruebas" ? `Guardado en modo pruebas. Comenta ${PALABRA_PRUEBA} desde otra cuenta.` : "Guardado. Sigue apagada.";
    return guardada
      ? enviar(`/api/automations?id=${guardada.id}`, "PATCH", cuerpo, texto)
      : enviar("/api/automations", "POST", { name: campana.nombre, ...cuerpo }, texto);
  }

  async function enviar(url: string, method: string, cuerpo: object, texto: string) {
    setOcupado(true);
    setAvisos([]);
    try {
      await pedir(url, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(cuerpo) });
      await cargar();
      setHecho(texto);
    } catch (e) {
      setAvisos([`No se ha guardado: ${(e as Error).message}`]);
    } finally {
      setOcupado(false);
    }
  }

  const cambia = (x: Partial<Ajustes>) => { setHecho(""); setAjustes((a) => (a ? { ...a, ...x } : a)); };
  const prueba = ajustes ? simular(ensayo, ajustes) : null;
  const filas = registros.filter((r) => vista === "comentarios" || (vista === "mensajes" ? r.status === "SENT" : r.status === "FAILED" || r.publicReplyError));
  const piezas = salud && [
    ["Base de datos", salud.checks.database?.status === "ok"], ["Cola", salud.checks.redis?.status === "ok" && salud.checks.queue?.status === "ok"],
    ["Trabajador que envía", Boolean(salud.checks.worker?.healthy)],
  ] as [string, boolean][] | null;

  return (
    <>
      <section className="panel rounded p-5">
        <div className="flex flex-wrap items-center gap-4">
          <img src="/campanas/logo-hesg.png" alt="HES Marketing · Software" className="h-14 w-14 rounded-lg" />
          <div className="mr-auto">
            <h2 className="text-lg font-semibold">{campana.nombre}</h2>
            <p className="text-sm text-muted">Estado: <b className={modo === "activa" ? "text-success" : modo === "pruebas" ? "text-warning" : "text-foreground"}>{MODOS.find((m) => m.id === modo)?.titulo}</b></p>
          </div>
          <ul className="flex flex-wrap gap-x-5 gap-y-1 text-sm">
            {piezas ? piezas.map(([n, ok]) => <li key={n} className={ok ? "text-success" : "text-error"}>{ok ? "✓" : "✕"} {n}</li>) : <li className="text-muted">Comprobando el sistema…</li>}
          </ul>
        </div>
        <div className="mt-5 grid gap-3 sm:grid-cols-3" role="group" aria-label="Estado de la automatización">
          {MODOS.map((m) => (
            <button key={m.id} type="button" disabled={ocupado || !ajustes} aria-pressed={modo === m.id} onClick={() => guardar(m.id)}
              className={`rounded border p-4 text-left disabled:opacity-60 ${modo === m.id ? "border-accent bg-background" : "border-border bg-background hover:border-border-hover"}`}>
              <span className="block text-sm font-semibold">{modo === m.id ? "● " : "○ "}{m.titulo}</span>
              <span className="text-xs text-muted">{m.texto}</span>
            </button>
          ))}
        </div>
        <div aria-live="polite">
          {hecho && <p className="mt-4 text-sm text-success">{hecho}</p>}
          {avisos.length > 0 && <ul className="mt-4 list-disc space-y-1 pl-5 text-sm text-error">{avisos.map((a) => <li key={a}>{a}</li>)}</ul>}
        </div>
      </section>

      <div className="grid items-start gap-6 lg:grid-cols-[300px_minmax(0,1fr)]">
        <section className="panel space-y-3 rounded p-5">
          <h2 className="font-semibold">Materiales</h2>
          {reel?.media_url ? (
            <>
              <video controls preload="none" poster={reel.thumbnail_url} src={reel.media_url} className="aspect-[9/16] w-full rounded bg-black" />
              <a className={`${boton} block text-center`} href={reel.media_url} target="_blank" rel="noreferrer">Descargar el Reel</a>
            </>
          ) : (
            <p className="rounded border border-border bg-background p-4 text-sm text-muted">El Reel se verá aquí cuando lo publiques en Instagram y lo elijas en «Publicación».</p>
          )}
          {ajustes?.postUrl && <a className={`${boton} block text-center`} href={ajustes.postUrl} target="_blank" rel="noreferrer">Ver en Instagram</a>}
          <a className={`${boton} block text-center`} href={campana.guia} download>Descargar la guía PDF</a>
        </section>

        <div className="space-y-6">
          <section className="panel rounded p-5">
            <h2 className="mb-4 font-semibold">Ajustes</h2>
            {!ajustes ? <p className="text-sm text-muted">Cargando…</p> : (
              <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); void guardar(modo); }}>
                <label className="block text-sm font-medium">Publicación
                  <select className={`${campo} mt-1`} value={ajustes.postId ?? ""} onChange={(e) => { const p = posts?.find((x) => x.id === e.target.value); cambia({ postId: p?.id ?? null, postUrl: p?.permalink ?? null }); }}>
                    <option value="">{posts === null ? "Cargando tus publicaciones…" : posts.length ? "Elige tu Reel" : "No se han podido cargar"}</option>
                    {ajustes.postId && !posts?.some((p) => p.id === ajustes.postId) && <option value={ajustes.postId}>Publicación guardada</option>}
                    {posts?.map((p) => <option key={p.id} value={p.id}>{new Date(p.timestamp).toLocaleDateString("es-ES")} · {(p.caption ?? "Sin texto").slice(0, 60)}</option>)}
                  </select>
                </label>
                <label className="block text-sm font-medium">Palabra clave
                  <input className={`${campo} mt-1`} maxLength={50} value={ajustes.palabra} onChange={(e) => cambia({ palabra: e.target.value })} />
                  <span className="mt-1 block text-xs font-normal text-muted">Da igual si la escriben con tilde o sin ella, en mayúsculas o en minúsculas.</span>
                </label>
                <label className="block text-sm font-medium">Enlace de la guía
                  <input className={`${campo} mt-1`} type="url" value={ajustes.enlace} onChange={(e) => cambia({ enlace: e.target.value.trim() })} />
                </label>
                <label className="block text-sm font-medium">Mensaje privado
                  <textarea className={`${campo} mt-1`} rows={11} value={ajustes.privado} onChange={(e) => cambia({ privado: e.target.value })} />
                  <span className="mt-1 block text-xs font-normal text-muted">Deja {"{enlace}"} donde quieras que aparezca la guía.</span>
                </label>
                <label className="flex items-start gap-2 text-sm font-medium">
                  <input type="checkbox" className="mt-0.5" checked={ajustes.soloSeguidores} onChange={(e) => cambia({ soloSeguidores: e.target.checked })} />
                  <span>Solo para seguidores<span className="mt-1 block text-xs font-normal text-muted">Instagram no dice quién te sigue hasta que la persona toca un botón. Por eso recibe antes un mensaje con el botón «{BOTON_SEGUIR}».</span></span>
                </label>
                {ajustes.soloSeguidores && (
                  <label className="block text-sm font-medium">Mensaje para pedir que te sigan
                    <textarea className={`${campo} mt-1`} rows={7} maxLength={MAX_SEGUIR} value={ajustes.avisoSeguir} onChange={(e) => cambia({ avisoSeguir: e.target.value })} />
                  </label>
                )}
                <label className="block text-sm font-medium">Respuesta pública
                  <textarea className={`${campo} mt-1`} rows={2} value={ajustes.publico} onChange={(e) => cambia({ publico: e.target.value })} />
                  <span className="mt-1 block text-xs font-normal text-muted">Déjala vacía si no quieres responder en público.</span>
                </label>
                <button type="submit" disabled={ocupado} className="rounded bg-foreground px-5 py-2.5 text-sm font-semibold text-background disabled:opacity-50">{ocupado ? "Guardando…" : "Guardar cambios"}</button>
              </form>
            )}
          </section>

          <section className="panel rounded p-5">
            <h2 className="font-semibold">Ensayo sin enviar nada</h2>
            <label className="mt-3 block text-sm font-medium">Escribe un comentario como si fueras un seguidor
              <input className={`${campo} mt-1`} value={ensayo} onChange={(e) => setEnsayo(e.target.value)} />
            </label>
            {prueba && (prueba.coincide ? (
              <div className="mt-4 space-y-3 text-sm">
                <p className="font-medium text-success">✓ Coincide. Se enviaría esto:</p>
                {prueba.publico && <div className="rounded border border-border bg-background p-3"><b className="block text-xs text-muted">Respuesta pública</b>{prueba.publico}</div>}
                {ajustes?.soloSeguidores && <div className="whitespace-pre-wrap break-words rounded border border-border bg-background p-3"><b className="block text-xs text-muted">Primero, el botón para seguidores</b>{ajustes.avisoSeguir}<span className="mt-2 block font-medium">[ {BOTON_SEGUIR} ]</span></div>}
                <div className="whitespace-pre-wrap break-words rounded border border-border bg-background p-3"><b className="block text-xs text-muted">{ajustes?.soloSeguidores ? "Después, si te sigue" : "Mensaje privado"}</b>{prueba.privado}</div>
              </div>
            ) : <p className="mt-4 text-sm text-muted">No coincide: no se enviaría nada.</p>)}
          </section>
        </div>
      </div>

      <section className="panel rounded p-5">
        <div className="mb-4 flex flex-wrap items-center gap-2">
          <h2 className="mr-auto font-semibold">Actividad reciente</h2>
          {(["comentarios", "mensajes", "errores"] as const).map((v) => (
            <button key={v} type="button" aria-pressed={vista === v} onClick={() => setVista(v)} className={`${boton} ${vista === v ? "border-accent" : ""}`}>
              {v === "comentarios" ? "Comentarios procesados" : v === "mensajes" ? "Mensajes enviados" : "Errores"}
            </button>
          ))}
          <button type="button" className={boton} onClick={() => cargar().catch((e: Error) => setAvisos([e.message]))}>Actualizar</button>
        </div>
        {filas.length === 0 ? <p className="text-sm text-muted">Todavía no hay nada aquí.</p> : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[680px] text-left text-sm">
              <thead><tr className="border-b border-border text-muted"><th className="py-2 pr-4 font-medium">Persona</th><th className="py-2 pr-4 font-medium">Comentario</th><th className="py-2 pr-4 font-medium">Privado</th><th className="py-2 pr-4 font-medium">Público</th><th className="py-2 font-medium">Fecha</th></tr></thead>
              <tbody>{filas.map((r) => (
                <tr key={r.id} className="border-b border-border align-top">
                  <td className="py-2 pr-4">{r.commenterName ? `@${r.commenterName}` : "Sin nombre"}</td>
                  <td className="max-w-xs break-words py-2 pr-4">{r.commentText}</td>
                  <td className="py-2 pr-4"><span className={r.status === "SENT" ? "text-success" : r.status === "FAILED" ? "text-error" : "text-warning"}>{ESTADOS[r.status] ?? r.status}</span>{r.errorMessage && <span className="block text-xs text-muted">{r.errorMessage}</span>}</td>
                  <td className="py-2 pr-4">{r.publicReplyError ? <span className="text-error">Error<span className="block text-xs text-muted">{r.publicReplyError}</span></span> : r.publicReplySentAt ? "Respondido" : "—"}</td>
                  <td className="whitespace-nowrap py-2">{new Date(r.createdAt).toLocaleString("es-ES", { dateStyle: "short", timeStyle: "short" })}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        )}
        <p className="mt-3 text-xs text-muted">Sale de los últimos 50 registros de tu cuenta. El historial completo está en «Registro de DMs».</p>
      </section>
    </>
  );
}
