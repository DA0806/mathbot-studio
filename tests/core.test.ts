import { describe, it, expect, vi } from "vitest";
import { parseGcode } from "../src/core/gcode";
import { referenceLimits, zero, validatePoint } from "../src/core/motion";
import { CommandQueue, WebSerialTransport } from "../src/core/serial";
import { evaluate, generate, originalPetals } from "../src/core/trajectory";
import { physicalMotionAvailable } from "../src/core/physical-profile";
describe("G-code y límites", () => {
  it("interpreta unidades, modo relativo y origen", () => {
    const p = parseGcode(
      "G21 G90\nG1 X10 F500\nG92 X0\nG91\nG1 X5\nG20 G90\nG1 X1",
      zero(),
      referenceLimits,
      2000,
    );
    expect(p.segments.map((s) => s.to.x)).toEqual([10, 15, 35.4]);
  });
  it("rechaza comandos y primer movimiento fuera de límites", () => {
    expect(() => parseGcode("M3", zero(), referenceLimits, 2000)).toThrow();
    expect(() => parseGcode("G1 X-1", zero(), referenceLimits, 2000)).toThrow();
    expect(() => validatePoint(zero(), referenceLimits, 3000, 2000)).toThrow();
  });
  it("recuerda la clase modal", () => {
    const p = parseGcode("G0 X1\nY2\nG1 X3", zero(), referenceLimits, 2000);
    expect(p.segments.map((s) => s.motion)).toEqual([0, 0, 1]);
  });
});
describe("cola serial", () => {
  it("acepta un comando a la vez", async () => {
    const q = new CommandQueue(async () => {});
    const p = q.send("M115");
    await expect(q.send("M119")).rejects.toThrow();
    q.receive("ok");
    await p;
  });
  it("un timeout invalida la sesión incluso con ok tardío", async () => {
    vi.useFakeTimers();
    const q = new CommandQueue(async () => {}, 30);
    const p = q.send("M115");
    const assertion = expect(p).rejects.toThrow();
    await vi.advanceTimersByTimeAsync(31);
    await assertion;
    q.receive("ok");
    await expect(q.send("M119")).rejects.toThrow();
    vi.useRealTimers();
  });
  it("el fallo por desconexión rechaza pendiente y cierra sesión", async () => {
    const q = new CommandQueue(async () => {});
    const p = q.send("M115");
    q.fail("desconexión");
    await expect(p).rejects.toThrow();
    await expect(q.send("M115")).rejects.toThrow();
  });
  it("ensambla fragmentos y libera reader antes de cerrar", async () => {
    let push!: (data: Uint8Array) => void;
    const stream = new ReadableStream<Uint8Array>({
      start(c) {
        push = (data) => c.enqueue(data);
      },
    });
    const close = vi.fn(async () => {
      expect(stream.locked).toBe(false);
    });
    const port = {
      open: async () => {},
      readable: stream,
      writable: new WritableStream<Uint8Array>(),
      close,
    } as unknown as SerialPort;
    const t = new WebSerialTransport(port);
    await t.open(115200);
    const got: string[] = [];
    t.read(
      (x) => got.push(x),
      () => {},
    );
    push(new TextEncoder().encode("o"));
    push(new TextEncoder().encode("k\r\n"));
    await new Promise((r) => setTimeout(r, 10));
    expect(got).toEqual(["ok"]);
    await t.close();
    expect(close).toHaveBeenCalledOnce();
  });
});
describe("trayectorias", () => {
  it("evalúa funciones seguras y rechaza asignaciones", () => {
    expect(evaluate("sin(pi/2)", 0)).toBeCloseTo(1);
    expect(() => evaluate("x=1", 0)).toThrow();
    expect(
      generate(["cos(t)", "sin(t)", "0"], 0, 1, 3, 1, zero()),
    ).toHaveLength(3);
  });
  it("mantiene ecuaciones originales de Avance 2", () => {
    const p = originalPetals();
    expect(p.map((x) => x.length)).toEqual([4001, 4001]);
    expect(p[0][0].x).toBeCloseTo(130);
  });
  it("no habilita actuación física", () =>
    expect(physicalMotionAvailable()).toBe(false));
});
