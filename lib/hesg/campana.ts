import { extractFirstUrl } from "@/lib/tracking/message";
import { matchKeywords } from "@/lib/utils/keyword-matcher";

/**
 * Campañas de HESGMARKETING. Para reutilizar el sistema con otra guía: copia
 * el bloque, cambia los textos y deja sus archivos en public/campanas/<id>/.
 */
export const CAMPANAS = [
  {
    id: "ahorrar-tokens",
    nombre: "Guía gratis · Ahorrar tokens",
    guia: "/campanas/ahorrar-tokens/guia-hesgmarketing-ahorrar-tokens.pdf",
    palabra: "GUÍA",
    publico:
      "¡Gracias por tu interés! Te hemos enviado un mensaje privado con la guía. 😊",
    privado:
      "¡Hola! 👋 Gracias por interesarte en HESGMARKETING.\n\nAquí tienes la guía gratuita que hemos preparado para ti.\n\n📘 DESCARGA TU GUÍA AQUÍ:\n{enlace}\n\nEsperamos que te resulte útil.\n¡Gracias por seguir HESGMARKETING!",
  },
  {
    id: "ayudantes-claude",
    nombre: "Guía gratis · 5 ayudantes con Claude",
    guia: "/campanas/ayudantes-claude/guia-hesgmarketing-5-ayudantes-con-claude.pdf",
    palabra: "CLAUDE",
    publico:
      "¡Gracias por tu interés! Te hemos enviado un mensaje privado con la guía. 😊",
    privado:
      "¡Hola! 👋 Gracias por interesarte en HESGMARKETING.\n\nAquí tienes la guía gratuita «5 ayudantes con Claude para tu negocio».\n\n📘 DESCARGA TU GUÍA AQUÍ:\n{enlace}\n\nEmpieza por uno solo: la tarea que más se repite en tu negocio.\n¡Gracias por seguir HESGMARKETING!",
  },
  {
    id: "que-suene-a-ti",
    nombre: "Guía gratis · Que suene a ti",
    guia: "/campanas/que-suene-a-ti/guia-hesgmarketing-que-suene-a-ti.pdf",
    palabra: "GUÍA",
    publico:
      "¡Gracias por tu interés! Te hemos enviado un mensaje privado con la guía. 😊",
    privado:
      "¡Hola! 👋 Gracias por interesarte en HESGMARKETING.\n\nAquí tienes la guía gratuita «Que suene a ti».\n\n📘 DESCARGA TU GUÍA AQUÍ:\n{enlace}\n\nEmpieza por buscar tres mensajes que hayas escrito tú.\n¡Gracias por seguir HESGMARKETING!",
  },
  {
    id: "whatsapp-solo",
    nombre: "Guía gratis · Tu WhatsApp contesta solo",
    guia: "/campanas/whatsapp-solo/guia-hesgmarketing-tu-whatsapp-contesta-solo.pdf",
    palabra: "GUÍA",
    publico:
      "¡Gracias por tu interés! Te hemos enviado un mensaje privado con la guía. 😊",
    privado:
      "¡Hola! 👋 Gracias por interesarte en HESGMARKETING.\n\nAquí tienes la guía gratuita «Tu WhatsApp contesta solo».\n\n📘 DESCARGA TU GUÍA AQUÍ:\n{enlace}\n\nEmpieza por el mensaje de bienvenida: copia el primero y cámbiale el nombre.\n¡Gracias por seguir HESGMARKETING!",
  },
  {
    id: "diez-ideas",
    nombre: "Guía gratis · 10 ideas con Claude",
    guia: "/campanas/diez-ideas/guia-hesgmarketing-10-ideas-con-claude.pdf",
    palabra: "GUÍA",
    publico:
      "¡Gracias por tu interés! Te hemos enviado un mensaje privado con la guía. 😊",
    privado:
      "¡Hola! 👋 Gracias por interesarte en HESGMARKETING.\n\nAquí tienes la guía gratuita «10 ideas con Claude para tu negocio», con los pasos del vídeo.\n\n📘 DESCARGA TU GUÍA AQUÍ:\n{enlace}\n\nEmpieza por una sola idea: la que más tiempo te ahorre.\n¡Gracias por seguir HESGMARKETING!",
  },
  {
    id: "doce-ideas",
    nombre: "Guía gratis · 12 ideas nuevas",
    guia: "/campanas/doce-ideas/guia-hesgmarketing-12-ideas-nuevas.pdf",
    palabra: "GUÍA",
    publico:
      "¡Gracias por tu interés! Te hemos enviado un mensaje privado con la guía. 😊",
    privado:
      "¡Hola! 👋 Gracias por interesarte en HESGMARKETING.\n\nAquí tienes la guía gratuita «12 ideas nuevas para tu negocio con IA», con los pasos del vídeo.\n\n📘 DESCARGA TU GUÍA AQUÍ:\n{enlace}\n\nEmpieza por una sola idea: la que más tiempo te ahorre.\n¡Gracias por seguir HESGMARKETING!",
  },
] as const;

export type Campana = (typeof CAMPANAS)[number];
export type Modo = "apagada" | "pruebas" | "activa";

/** Solo quien conoce esta palabra dispara la campaña en modo pruebas. */
export const PALABRA_PRUEBA = "PRUEBAHESG";
/** Instagram admite 1.000 bytes por mensaje: los emojis y tildes ocupan más. */
export const MAX_BYTES = 1000;
/** El sistema recorta ahí el texto de los mensajes con botón. */
export const MAX_SEGUIR = 640;
export const BOTON_SEGUIR = "Ya te sigo ✅";
export const TEXTO_SEGUIR =
  "¡Hola! 👋 Tu guía gratuita está lista.\n\nEl contenido lo comparto con mis seguidores. Si todavía no me sigues, entra en mi perfil y pulsa «Seguir».\n\nDespués, toca este botón y te la envío. Si acabas de seguirme, puede tardar un minuto.";

export interface Ajustes {
  palabra: string;
  privado: string;
  publico: string;
  enlace: string;
  soloSeguidores: boolean;
  avisoSeguir: string;
  postId: string | null;
  postUrl: string | null;
}

interface Guardada {
  goal: string | null;
  keywords: string[];
  dmMessage: string;
  publicReplyMessage: string | null;
  postId: string | null;
  postUrl: string | null;
  requireFollow: boolean;
  followPromptMessage: string | null;
  isActive: boolean;
}

const MARCA = "Palabra: ";

export function componerPrivado(privado: string, enlace: string): string {
  return privado.replaceAll("{enlace}", enlace);
}

export function modoDe(c: Pick<Guardada, "isActive" | "keywords"> | null): Modo {
  if (!c?.isActive) return "apagada";
  return c.keywords.includes(PALABRA_PRUEBA) ? "pruebas" : "activa";
}

/** Recupera del registro guardado los campos que se editan en el panel. */
export function leerAjustes(c: Guardada): Ajustes {
  const enlace = extractFirstUrl(c.dmMessage) ?? "";
  return {
    palabra: c.goal?.startsWith(MARCA)
      ? c.goal.slice(MARCA.length)
      : (c.keywords[0] ?? ""),
    privado: enlace ? c.dmMessage.replaceAll(enlace, "{enlace}") : c.dmMessage,
    publico: c.publicReplyMessage ?? "",
    enlace,
    soloSeguidores: c.requireFollow,
    avisoSeguir: c.followPromptMessage || TEXTO_SEGUIR,
    postId: c.postId,
    postUrl: c.postUrl,
  };
}

export function revisar(a: Ajustes): string[] {
  const fallos: string[] = [];
  const palabra = a.palabra.trim();
  if (!palabra || palabra.length > 50) fallos.push("Escribe una palabra clave de hasta 50 letras.");
  if (!a.privado.includes("{enlace}")) fallos.push("El mensaje privado debe incluir {enlace}: ahí irá la guía.");
  let url: URL | null = null;
  try {
    url = new URL(a.enlace);
  } catch {}
  if (url?.protocol !== "https:") fallos.push("El enlace de la guía debe empezar por https://");
  if (new TextEncoder().encode(componerPrivado(a.privado, a.enlace)).length > MAX_BYTES)
    fallos.push("El mensaje privado es demasiado largo para Instagram. Acórtalo.");
  if (a.soloSeguidores && (!a.avisoSeguir.trim() || a.avisoSeguir.length > MAX_SEGUIR))
    fallos.push(`Escribe el mensaje para pedir que te sigan, de hasta ${MAX_SEGUIR} letras.`);
  if (!a.postId) fallos.push("Elige la publicación donde funcionará.");
  return fallos;
}

/** Cuerpo que espera /api/automations. */
export function paraGuardar(a: Ajustes, modo: Modo) {
  const palabra = a.palabra.trim();
  const publico = a.publico.trim();
  return {
    goal: MARCA + palabra,
    postId: a.postId,
    postUrl: a.postUrl,
    matchAnyPost: false,
    pendingNextReel: false,
    matchAnyWord: false,
    wholeWordMatch: true,
    keywords: [modo === "pruebas" ? PALABRA_PRUEBA : palabra],
    dmMessage: componerPrivado(a.privado, a.enlace),
    requireFollow: a.soloSeguidores,
    followPromptMessage: a.soloSeguidores ? a.avisoSeguir.trim() : null,
    followPromptButtonLabel: a.soloSeguidores ? BOTON_SEGUIR : null,
    publicReplyEnabled: Boolean(publico),
    publicReplyMessages: publico ? [publico] : [],
    isActive: modo !== "apagada",
  };
}

/** Ensayo en pantalla con las mismas reglas del sistema. No envía nada. */
export function simular(comentario: string, a: Ajustes) {
  const coincide = matchKeywords(comentario, [a.palabra.trim()], true).matched;
  return coincide
    ? { coincide, publico: a.publico.trim(), privado: componerPrivado(a.privado, a.enlace) }
    : { coincide, publico: "", privado: "" };
}
