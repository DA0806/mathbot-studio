import { describe, it, expect, vi } from "vitest";
import { MarlinDiagnostic } from "../src/core/marlin";
import {
  COMMIT,
  validateProfile,
  readProfile,
} from "../src/core/physical-profile";
import type { Transport } from "../src/core/serial";
import { createHash, webcrypto } from "node:crypto";

const axis = {
  steps_per_mm: 80,
  max_feed_mm_s: 10,
  max_accel_mm_s2: 100,
  travel_mm: 100,
  home_direction: -1 as const,
  invert_direction: false,
  endstop_inverting: false,
};
const xyz = (v: number) => ({ x: v, y: v, z: v });
const profile = {
  schema: 1 as const,
  machine: "MATHBOT-XYZ" as const,
  firmware: { release: "2.1.3" as const, commit: COMMIT },
  calibration: {
    axes: { x: axis, y: axis, z: axis },
    homing_feed_mm_min: xyz(100),
    work: {
      origin_mm: xyz(0),
      pen_contact_z_mm: 0,
      safe_z_mm: 10,
      magnet_offset_mm: xyz(0),
      sensor_offset_mm: xyz(0),
    },
  },
  drivers: {
    type: "DRV8825" as const,
    microsteps: xyz(16),
    vref_v: xyz(0.5),
    rsense_ohm: xyz(0.1),
  },
  review: { operator: "test", date: "2026-01-01", evidence: "test" },
  aux: { enabled: false as const },
};
Object.defineProperty(globalThis, "crypto", {
  value: webcrypto,
  configurable: true,
});
const bytes = new TextEncoder().encode(JSON.stringify(profile));
const hash = createHash("sha256").update(bytes).digest("hex");
function fake(
  options: {
    motion?: boolean;
    cap?: boolean;
    designated?: boolean;
    hold?: string;
    failure?: string;
  } = {},
) {
  let line: (s: string) => void = () => {},
    end: () => void = () => {},
    pos = xyz(0);
  const sent: string[] = [];
  const transport: Transport = {
    open: async () => {},
    close: async () => {},
    read: (a, b) => {
      line = a;
      end = b;
    },
    write: async (command) => {
      sent.push(command);
      if (command === options.hold) return;
      queueMicrotask(() => {
        if (command === "M115") {
          line(
            `FIRMWARE_NAME:Marlin 2.1.3 MACHINE_TYPE:${options.designated === false ? "other" : "MATHBOT-XYZ"}`,
          );
          if (options.cap !== false) line("Cap:EMERGENCY_PARSER:1");
        }
        if (command === "M790")
          line(
            `MATHBOT:1 PROFILE:${hash} MOTION:${options.motion === false ? 0 : 1} AUX:0`,
          );
        if (command === "M119") {
          line("x_min: open");
          line("y_min: open");
          line("z_min: open");
        }
        if (command === "G28" && options.failure) line(options.failure);
        if (command.startsWith("G1 ")) {
          const m = command.match(/X(\S+) Y(\S+) Z(\S+)/)!;
          pos = { x: +m[1], y: +m[2], z: +m[3] };
        }
        if (command === "M114")
          line(
            `X:${pos.x.toFixed(2)} Y:${pos.y.toFixed(2)} Z:${pos.z.toFixed(2)} E:0`,
          );
        line("ok");
      });
    },
  };
  return {
    sent,
    line: (s: string) => line(s),
    end: () => end(),
    adapter: new MarlinDiagnostic(
      transport,
      () => {},
      () => {},
      0,
    ),
  };
}
describe("sesión física", () => {
  it("valida el esquema estricto y calcula hash del archivo exacto", async () => {
    validateProfile(profile);
    expect(() => validateProfile({ ...profile, extra: true })).toThrow();
    const a = await readProfile(
      new TextEncoder().encode(JSON.stringify(profile)),
    );
    const b = await readProfile(
      new TextEncoder().encode(JSON.stringify(profile) + "\n"),
    );
    expect(a.hash).not.toBe(b.hash);
  });
  it("bloquea identidad, capacidad, baud, perfil y confirmación incorrectos", async () => {
    for (const options of [
      { designated: false },
      { cap: false },
      { motion: false },
    ]) {
      const f = fake(options);
      await f.adapter.open(115200);
      await expect(f.adapter.authorize(bytes, true)).rejects.toThrow();
      if (options.designated === false) expect(f.sent).not.toContain("M790");
    }
    const f = fake();
    await f.adapter.open(9600);
    await expect(f.adapter.authorize(bytes, true)).rejects.toThrow();
    const g = fake();
    await g.adapter.open(115200);
    await expect(
      g.adapter.authorize(
        new TextEncoder().encode(JSON.stringify(profile) + "\n"),
        true,
      ),
    ).rejects.toThrow();
    await expect(g.adapter.authorize(bytes, false)).rejects.toThrow();
  });
  it("autoriza, referencia y confirma cada segmento con M400 y M114", async () => {
    const f = fake();
    await f.adapter.open(115200);
    await f.adapter.authorize(bytes, true);
    await expect(f.adapter.move(xyz(1), 100)).rejects.toThrow();
    await f.adapter.home();
    await f.adapter.move({ x: 10, y: 0, z: 0 }, 600);
    expect(f.sent).toEqual([
      "M115",
      "M790",
      "M119",
      "G21",
      "G90",
      "G92.1",
      "G28",
      "M400",
      "M114",
      "G1 X10 Y0 Z0 F600",
      "M400",
      "M114",
    ]);
    await expect(f.adapter.move({ x: 101, y: 0, z: 0 }, 100)).rejects.toThrow();
    await expect(f.adapter.move({ x: 11, y: 0, z: 0 }, 601)).rejects.toThrow();
    const before = f.sent.length;
    await expect(
      f.adapter.programSegment("G1 X12 F100\nG1 X13 F1000", true),
    ).rejects.toThrow();
    await expect(f.adapter.programSegment("G1 X12", false)).rejects.toThrow();
    await expect(
      f.adapter.programSegment(
        "; REFERENCIA MATLAB: solo simulación\nG1 X12",
        true,
      ),
    ).rejects.toThrow();
    expect(f.sent.length).toBe(before);
    await f.adapter.programSegment("G1 X12 F100\nG1 X13", true);
    expect(f.sent.slice(-6)).toEqual([
      "G1 X12 Y0 Z0 F100",
      "M400",
      "M114",
      "G1 X13 Y0 Z0 F100",
      "M400",
      "M114",
    ]);
  });
  it("invalida el estado ante reset y desconexión", async () => {
    for (const event of ["start", "disconnect"]) {
      const f = fake();
      await f.adapter.open(115200);
      await f.adapter.authorize(bytes, true);
      await f.adapter.home();
      if (event === "start") f.line("start");
      else f.end();
      expect(f.adapter.physicalStatus.armed).toBe(false);
      expect(f.adapter.physicalStatus.pose).toBeUndefined();
    }
  });
  it("rechaza avisos de homing incluso seguidos por ok", async () => {
    for (const failure of ["echo:Home XYZ First", "Error: Homing Failed"]) {
      const f = fake({ failure });
      await f.adapter.open(115200);
      await f.adapter.authorize(bytes, true);
      await expect(f.adapter.home()).rejects.toThrow();
      expect(f.adapter.physicalStatus.armed).toBe(false);
    }
  });
  it("M112 interrumpe el ACK pendiente inmediatamente", async () => {
    const f = fake({ hold: "G28" });
    await f.adapter.open(115200);
    await f.adapter.authorize(bytes, true);
    const homing = f.adapter.home();
    const rejection = expect(homing).rejects.toThrow();
    await vi.waitFor(() => expect(f.sent).toContain("G28"));
    await f.adapter.emergency();
    await rejection;
    expect(f.sent.at(-1)).toBe("M112");
    expect(f.adapter.physicalStatus.armed).toBe(false);
  });
  it("intenta M112 antes del cierre con escritura de movimiento bloqueada", async () => {
    let line: (s: string) => void = () => {};
    const events: string[] = [];
    const transport: Transport = {
      open: async () => {},
      close: async () => {
        events.push("close");
      },
      read: (f) => {
        line = f;
      },
      write: async (cmd) => {
        events.push(cmd);
        if (cmd.startsWith("G1 ")) return new Promise<void>(() => {});
        queueMicrotask(() => {
          if (cmd === "M115") {
            line("FIRMWARE_NAME:Marlin 2.1.3 MACHINE_TYPE:MATHBOT-XYZ");
            line("Cap:EMERGENCY_PARSER:1");
          }
          if (cmd === "M790") line(`MATHBOT:1 PROFILE:${hash} MOTION:1 AUX:0`);
          if (cmd === "M119") {
            line("x_min: open");
            line("y_min: open");
            line("z_min: open");
          }
          if (cmd === "M114") line("X:0 Y:0 Z:0");
          line("ok");
        });
      },
    };
    let adapter!: MarlinDiagnostic;
    adapter = new MarlinDiagnostic(
      transport,
      () => {},
      () => {
        void adapter.close();
      },
      0,
    );
    await adapter.open(115200);
    await adapter.authorize(bytes, true);
    await adapter.home();
    const moving = adapter.move({ x: 1, y: 0, z: 0 }, 100);
    const rejection = expect(moving).rejects.toThrow();
    await vi.waitFor(() =>
      expect(events.some((e) => e.startsWith("G1 "))).toBe(true),
    );
    await adapter.emergency();
    await rejection;
    expect(events.indexOf("M112")).toBeGreaterThan(-1);
    expect(events.indexOf("M112")).toBeLessThan(events.indexOf("close"));
  });
  it("dos paradas y cierre comparten el intento M112 antes de cerrar", async () => {
    let line: (s: string) => void = () => {};
    let release!: () => void;
    const events: string[] = [];
    const failure = vi.fn();
    const transport: Transport = {
      open: async () => {},
      close: async () => {
        events.push("close");
      },
      read: (f) => {
        line = f;
      },
      write: async (cmd) => {
        events.push(cmd);
        if (cmd === "M112")
          return new Promise<void>((resolve) => {
            release = resolve;
          });
        queueMicrotask(() => {
          if (cmd === "M115") {
            line("FIRMWARE_NAME:Marlin 2.1.3 MACHINE_TYPE:MATHBOT-XYZ");
            line("Cap:EMERGENCY_PARSER:1");
          }
          if (cmd === "M790") line(`MATHBOT:1 PROFILE:${hash} MOTION:1 AUX:0`);
          line("ok");
        });
      },
    };
    const adapter = new MarlinDiagnostic(transport, () => {}, failure, 0);
    await adapter.open(115200);
    const first = adapter.emergency(),
      second = adapter.emergency(),
      closing = adapter.close();
    await vi.waitFor(() => expect(events).toContain("M112"));
    expect(events.filter((e) => e === "M112")).toHaveLength(1);
    expect(events).not.toContain("close");
    expect(failure).not.toHaveBeenCalled();
    release();
    await Promise.all([first, second, closing]);
    expect(failure).toHaveBeenCalledOnce();
    expect(events.indexOf("M112")).toBeLessThan(events.indexOf("close"));
  });
});
