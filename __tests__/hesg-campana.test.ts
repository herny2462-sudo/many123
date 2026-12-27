import { createHmac } from "crypto";
import { existsSync } from "fs";
import { describe, expect, it, vi } from "vitest";
import {
  BOTON_SEGUIR, CAMPANAS, MAX_BYTES, MAX_SEGUIR, PALABRA_PRUEBA, TEXTO_SEGUIR, componerPrivado, leerAjustes, modoDe, paraGuardar, revisar, simular,
  type Ajustes,
} from "@/lib/hesg/campana";
import { parseCommentEvents, verifyWebhookSignature } from "@/lib/meta/webhook";
import { matchKeywords } from "@/lib/utils/keyword-matcher";

const enlace = "https://ejemplo.test/guia.pdf";
const base: Ajustes = {
  palabra: CAMPANAS[0].palabra, privado: CAMPANAS[0].privado, publico: CAMPANAS[0].publico,
  enlace, soloSeguidores: true, avisoSeguir: TEXTO_SEGUIR, postId: "17900000000000001", postUrl: "https://www.instagram.com/reel/abc/",
};

describe("palabra clave GUÍA", () => {
  it.each(["GUÍA", "guia", "Guía", "GUIA", "guía!!", "Quiero la guia 😊", "GUI\u0301A", "  guía.  "])("reconoce «%s»", (t) => {
    expect(simular(t, base).coincide).toBe(true);
  });
  it.each(["", "guiado", "seguía", "guías de viaje", "me gusta", "😊"])("ignora «%s»", (t) => {
    expect(simular(t, base).coincide).toBe(false);
  });
});

describe("campaña CLAUDE", () => {
  const c = CAMPANAS.find((x) => x.id === "ayudantes-claude")!;
  const a: Ajustes = { ...base, palabra: c.palabra, privado: c.privado, publico: c.publico };
  it.each(["CLAUDE", "claude", "Claude!!", "Quiero la guía, Claude 😊"])("reconoce «%s»", (t) => {
    expect(simular(t, a).coincide).toBe(true);
  });
  it.each(["guia", "claudia", "Claudete", "me gusta"])("ignora «%s»", (t) => {
    expect(simular(t, a).coincide).toBe(false);
  });
  it("no se mezcla con la campaña GUÍA y nace apagada y solo para seguidores", () => {
    expect(simular("claude", base).coincide).toBe(false);
    expect(new Set(CAMPANAS.map((x) => x.nombre)).size).toBe(CAMPANAS.length);
    expect(modoDe(null)).toBe("apagada");
    expect(paraGuardar(a, "apagada")).toMatchObject({ isActive: false, requireFollow: true });
  });
});

describe("mensajes", () => {
  it("pone el enlace y cabe en el límite de Instagram", () => {
    for (const c of CAMPANAS) {
      const m = componerPrivado(c.privado, enlace);
      expect(m).toContain(`AQUÍ:\n${enlace}\n`);
      expect(m).not.toContain("{");
      expect(new TextEncoder().encode(m).length).toBeLessThanOrEqual(MAX_BYTES);
    }
  });
  it("detecta ajustes incorrectos", () => {
    expect(revisar(base)).toEqual([]);
    expect(revisar({ ...base, palabra: " " })).toHaveLength(1);
    expect(revisar({ ...base, enlace: "http://ejemplo.test/x" })).toHaveLength(1);
    expect(revisar({ ...base, enlace: "javascript:alert(1)" })).toHaveLength(1);
    expect(revisar({ ...base, privado: "sin enlace" })).toHaveLength(1);
    expect(revisar({ ...base, postId: null })).toHaveLength(1);
    expect(revisar({ ...base, privado: "😊".repeat(260) + "{enlace}" })).toHaveLength(1);
  });
});

describe("modos", () => {
  const guardar = (m: "apagada" | "pruebas" | "activa") => {
    const g = paraGuardar(base, m);
    return { ...g, publicReplyMessage: g.publicReplyMessages[0] ?? null };
  };
  it.each(["apagada", "pruebas", "activa"] as const)("guarda y recupera el modo %s sin perder nada", (m) => {
    expect(modoDe(guardar(m))).toBe(m);
    expect(leerAjustes(guardar(m))).toEqual(base);
  });
  it("en pruebas no responde a un seguidor que escribe GUÍA", () => {
    const k = guardar("pruebas").keywords;
    expect(matchKeywords("GUÍA", k, true).matched).toBe(false);
    expect(matchKeywords(PALABRA_PRUEBA.toLowerCase(), k, true).matched).toBe(true);
  });
  it("con «solo seguidores» pide seguir antes y sin él lo guarda apagado", () => {
    expect(guardar("activa")).toMatchObject({ requireFollow: true, followPromptMessage: TEXTO_SEGUIR, followPromptButtonLabel: BOTON_SEGUIR });
    expect(TEXTO_SEGUIR.length).toBeLessThanOrEqual(MAX_SEGUIR);
    expect(BOTON_SEGUIR.length).toBeLessThanOrEqual(20);
    expect(TEXTO_SEGUIR).not.toContain("http");
    const libre = { ...base, soloSeguidores: false };
    expect(paraGuardar(libre, "activa")).toMatchObject({ requireFollow: false, followPromptMessage: null });
    expect(revisar({ ...base, avisoSeguir: " " })).toHaveLength(1);
    expect(revisar({ ...libre, avisoSeguir: " " })).toEqual([]);
  });
  it("nunca se aplica a todas las publicaciones", () => {
    expect(guardar("activa")).toMatchObject({ matchAnyPost: false, matchAnyWord: false, postId: base.postId });
  });
});

describe("aviso de Meta", () => {
  const cuerpo = JSON.stringify({ object: "instagram", entry: [{ id: "1784", time: 1, changes: [{ field: "comments", value: { id: "c1", text: "Guía", from: { id: "u1", username: "cliente" }, media: { id: base.postId } } }] }] });
  it("solo acepta la firma correcta y extrae el comentario", () => {
    vi.stubEnv("FACEBOOK_APP_SECRET", "secreto-de-prueba");
    const firma = "sha256=" + createHmac("sha256", "secreto-de-prueba").update(cuerpo).digest("hex");
    expect(verifyWebhookSignature(cuerpo, firma)).toBe(true);
    expect(verifyWebhookSignature(cuerpo + " ", firma)).toBe(false);
    expect(verifyWebhookSignature(cuerpo, null)).toBe(false);
    const [e] = parseCommentEvents(JSON.parse(cuerpo));
    expect(e).toMatchObject({ commentId: "c1", mediaId: base.postId, commenterId: "u1" });
    expect(simular(e.commentText, base).coincide).toBe(true);
    vi.unstubAllEnvs();
  });
});

it("los archivos descargables existen", () => {
  for (const c of CAMPANAS) expect(existsSync(`public${c.guia}`), c.guia).toBe(true);
});
