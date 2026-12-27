/**
 * Pulsaciones del botón «Ya te sigo», leídas del buzón.
 *
 * Meta solo entrega los avisos `messages` y `messaging_postbacks` según el nivel
 * de acceso de la aplicación. Sin ellos, quien toca el botón no recibe nada. La
 * pulsación sí aparece en la conversación como un mensaje de la persona con el
 * texto del botón, así que se busca ahí con la API oficial y se encola igual que
 * si hubiera llegado el aviso.
 *
 * La lista de personas a la espera vive en memoria para no despertar la base de
 * datos en cada consulta. Se rehace al arrancar y en cada barrido de comentarios.
 */
import { prisma } from "@/lib/db/client";
import {
  createInstagramContext,
  type InstagramContext,
  type ProviderAccount,
} from "@/lib/instagram/provider";
import { getRecentInbox } from "@/lib/meta/client";
import { getDMQueue, POSTBACK_JOB_NAME } from "@/lib/queue/client";

type Cuenta = ProviderAccount & { id: string; instagramId: string };
interface Espera {
  cuenta: Cuenta;
  automationId: string;
  boton: string;
  /** Solo cuentan las pulsaciones posteriores a este momento. */
  desde: number;
}

const HORA = 3_600_000;
/** Meta solo deja contestar 24 h después de la pulsación. */
const VENTANA = 23 * HORA;
const MAX_ESPERA = 7 * 24 * HORA;
const PAUSA_ERROR = 5 * 60_000;
/** Tras media hora sin novedades basta con mirar cada dos minutos. */
const CALMA = HORA / 2;
const RITMO_CALMA = 2 * 60_000;

const esperas = new Map<string, Espera>();
const contextos = new Map<string, { contexto: InstagramContext; hasta: number }>();
let actividad = 0;
let ultima = 0;
let pausaHasta = 0;
let ocupado = false;

const clave = (cuenta: string, persona: string) => `${cuenta}|${persona}`;

/** Se llama al enviar el mensaje con el botón. */
export function esperarPulsacion(
  cuenta: Cuenta,
  persona: string,
  automationId: string,
  boton: string,
  ahora = Date.now()
): void {
  if (cuenta.provider === "ZERNIO") return;
  esperas.set(clave(cuenta.id, persona), { cuenta, automationId, boton, desde: ahora - 60_000 });
  actividad = ahora;
}

/** Recupera de la base de datos a quienes siguen a la espera. */
export async function cargarEsperas(ahora = Date.now()): Promise<number> {
  const logs = await prisma.dmLog.findMany({
    where: {
      status: "SENT",
      dmSentAt: { gte: new Date(ahora - MAX_ESPERA) },
      automation: { isActive: true, requireFollow: true },
    },
    orderBy: { dmSentAt: "asc" },
    select: {
      commenterId: true,
      commentId: true,
      dmSentAt: true,
      automation: {
        select: { id: true, followPromptButtonLabel: true, instagramAccount: true },
      },
    },
  });
  const nuevas = new Map<string, Espera>();
  for (const log of logs) {
    const { automation } = log;
    const cuenta = automation.instagramAccount as unknown as Cuenta;
    const boton = automation.followPromptButtonLabel;
    if (!boton || !log.dmSentAt || cuenta.provider === "ZERNIO") continue;
    const k = clave(cuenta.id, log.commenterId);
    // Una guía ya entregada solo se repite si vuelven a tocar después.
    const entregada = log.commentId.startsWith("reveal:");
    const previa = nuevas.get(k);
    nuevas.set(k, {
      cuenta,
      automationId: automation.id,
      boton,
      desde: Math.max(
        entregada ? log.dmSentAt.getTime() : (previa?.desde ?? log.dmSentAt.getTime() - 60_000),
        esperas.get(k)?.desde ?? 0
      ),
    });
  }
  esperas.clear();
  for (const [k, v] of nuevas) esperas.set(k, v);
  contextos.clear();
  if (nuevas.size && !actividad) actividad = ahora;
  return esperas.size;
}

/** Una consulta por cuenta con gente a la espera. Devuelve cuántas encoló. */
export async function consultarPulsaciones(ahora = Date.now()): Promise<number> {
  if (ocupado || !esperas.size || ahora < pausaHasta) return 0;
  if (ahora - actividad > CALMA && ahora - ultima < RITMO_CALMA) return 0;
  ocupado = true;
  ultima = ahora;
  let encoladas = 0;
  try {
    const cuentas = new Map([...esperas.values()].map((e) => [e.cuenta.id, e.cuenta]));
    for (const cuenta of cuentas.values()) {
      let guardado = contextos.get(cuenta.id);
      if (!guardado || guardado.hasta < ahora) {
        guardado = { contexto: await createInstagramContext(cuenta), hasta: ahora + HORA };
        contextos.set(cuenta.id, guardado);
      }
      if (guardado.contexto.provider !== "META") continue;
      const conversaciones = await getRecentInbox(guardado.contexto, cuenta.instagramId);
      for (const m of conversaciones.flatMap((c) => c.messages?.data ?? [])) {
        const persona = m.from?.id;
        const cuando = Date.parse(m.created_time ?? "");
        const espera = persona && esperas.get(clave(cuenta.id, persona));
        if (!persona || !espera || !m.id || Number.isNaN(cuando)) continue;
        if (m.message?.trim() !== espera.boton.trim()) continue;
        if (cuando <= espera.desde || cuando < ahora - VENTANA) continue;
        await getDMQueue().add(
          POSTBACK_JOB_NAME,
          {
            instagramAccountId: cuenta.instagramId,
            accountConnectionId: cuenta.id,
            userId: persona,
            payload: `followcheck:${espera.automationId}`,
            mid: m.id,
          },
          { jobId: `postback_${cuenta.instagramId}_${persona}_${m.id.replace(/:/g, "_")}` }
        );
        // Los mensajes llegan del más nuevo al más antiguo: varias pulsaciones
        // seguidas cuentan como una.
        espera.desde = cuando;
        actividad = ahora;
        encoladas++;
      }
    }
  } catch (error) {
    pausaHasta = ahora + PAUSA_ERROR;
    contextos.clear();
    throw error;
  } finally {
    ocupado = false;
  }
  return encoladas;
}

/** Solo para los ensayos. */
export function reiniciarEsperas(): void {
  esperas.clear();
  contextos.clear();
  actividad = ultima = pausaHasta = 0;
  ocupado = false;
}
