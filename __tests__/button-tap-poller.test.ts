import { beforeEach, describe, expect, it, vi } from "vitest";

const { add, buzon, findMany } = vi.hoisted(() => ({ add: vi.fn(), buzon: vi.fn(), findMany: vi.fn() }));
vi.mock("@/lib/queue/client", () => ({ getDMQueue: () => ({ add }), POSTBACK_JOB_NAME: "process-postback" }));
vi.mock("@/lib/db/client", () => ({ prisma: { dmLog: { findMany } } }));
vi.mock("@/lib/meta/client", () => ({ getRecentInbox: buzon }));
vi.mock("@/lib/instagram/provider", () => ({ createInstagramContext: async () => ({ provider: "META", accessToken: "x" }) }));

import { cargarEsperas, consultarPulsaciones, esperarPulsacion, reiniciarEsperas } from "@/lib/polling/button-tap-poller";

const T = Date.parse("2026-12-27T02:00:00Z");
const cuenta = { id: "c1", instagramId: "ig1", provider: "META" } as never;
const boton = "Ya te sigo ✅";
const msg = (from: string, message: string, seg: number, id = `m${seg}`) => ({
  id, message, from: { id: from }, created_time: new Date(T + seg * 1000).toISOString().replace(".000Z", "+0000"),
});
const bandeja = (...m: unknown[]) => buzon.mockResolvedValue([{ id: "conv", messages: { data: m } }]);

beforeEach(() => { reiniciarEsperas(); add.mockReset(); buzon.mockReset(); findMany.mockReset(); });

describe("pulsaciones leídas del buzón", () => {
  it("sin nadie a la espera no consulta Instagram", async () => {
    expect(await consultarPulsaciones(T)).toBe(0);
    expect(buzon).not.toHaveBeenCalled();
  });

  it("encola una sola vez aunque toquen tres veces, y otra si vuelven a tocar", async () => {
    esperarPulsacion(cuenta, "p1", "a1", boton, T);
    bandeja(msg("p1", boton, 30), msg("p1", boton, 20), msg("p1", boton, 10));
    expect(await consultarPulsaciones(T + 40_000)).toBe(1);
    expect(add).toHaveBeenCalledWith("process-postback",
      { instagramAccountId: "ig1", accountConnectionId: "c1", userId: "p1", payload: "followcheck:a1", mid: "m30" },
      { jobId: "postback_ig1_p1_m30" });
    expect(await consultarPulsaciones(T + 60_000)).toBe(0);
    bandeja(msg("p1", boton, 70), msg("p1", boton, 30));
    expect(await consultarPulsaciones(T + 80_000)).toBe(1);
  });

  it("ignora otros textos, a la propia cuenta, a desconocidos y lo que supera la ventana de Meta", async () => {
    esperarPulsacion(cuenta, "p1", "a1", boton, T);
    bandeja(msg("p1", "hola", 5), msg("ig1", boton, 6), msg("otro", boton, 7), msg("p1", boton, -3600));
    expect(await consultarPulsaciones(T + 20_000)).toBe(0);
    bandeja(msg("p1", boton, 10));
    expect(await consultarPulsaciones(T + 24 * 3_600_000)).toBe(0);
    expect(add).not.toHaveBeenCalled();
  });

  it("al reiniciar recupera las esperas y no repite una guía ya entregada", async () => {
    const automation = { id: "a1", followPromptButtonLabel: boton, instagramAccount: cuenta };
    findMany.mockResolvedValue([
      { commenterId: "p1", commentId: "com1", dmSentAt: new Date(T), automation },
      { commenterId: "p2", commentId: "com2", dmSentAt: new Date(T), automation },
      { commenterId: "p2", commentId: "reveal:p2", dmSentAt: new Date(T + 60_000), automation },
    ]);
    expect(await cargarEsperas(T + 90_000)).toBe(2);
    bandeja(msg("p1", boton, 30), msg("p2", boton, 31));
    expect(await consultarPulsaciones(T + 100_000)).toBe(1);
    expect(add.mock.calls[0][1].userId).toBe("p1");
    await cargarEsperas(T + 110_000);
    expect(await consultarPulsaciones(T + 120_000)).toBe(0);
  });

  it("tras un error de Instagram espera cinco minutos", async () => {
    esperarPulsacion(cuenta, "p1", "a1", boton, T);
    buzon.mockRejectedValueOnce(new Error("límite"));
    await expect(consultarPulsaciones(T)).rejects.toThrow("límite");
    bandeja(msg("p1", boton, 5));
    expect(await consultarPulsaciones(T + 60_000)).toBe(0);
    expect(await consultarPulsaciones(T + 301_000)).toBe(1);
  });

  it("si no hay novedades baja el ritmo", async () => {
    esperarPulsacion(cuenta, "p1", "a1", boton, T);
    bandeja();
    const luego = T + 2 * 3_600_000;
    await consultarPulsaciones(luego);
    await consultarPulsaciones(luego + 20_000);
    expect(buzon).toHaveBeenCalledTimes(1);
    await consultarPulsaciones(luego + 121_000);
    expect(buzon).toHaveBeenCalledTimes(2);
  });
});
