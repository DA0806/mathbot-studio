import { describe, expect, it } from "vitest";
import {
  DashboardLines,
  parseDashboardLine,
  estimateMagnetMove,
  estimateTransport,
  dashboardProfile,
} from "../src/core/dashboard-v3";
import { DashboardDiagnostic } from "../src/core/dashboard-diagnostic";
import type { Transport } from "../src/core/serial";
import { WebSerialTransport } from "../src/core/serial";
import { planDashboardProgram } from "../src/core/dashboard-plan";

describe("Dashboard v3 documentado", () => {
  it("interpreta estimación reportada por el firmware", () => {
    expect(parseDashboardLine("ESTIMADO_IMAN_MS=20300")).toEqual({
      type: "magnetEstimate",
      milliseconds: 20300,
    });
    expect(parseDashboardLine("ESTIMADO_IMAN_MS=-1")).toEqual({
      type: "unknown",
      raw: "ESTIMADO_IMAN_MS=-1",
    });
  });
  it("reconstruye líneas fragmentadas con CR, LF y CRLF", () => {
    const lines = new DashboardLines();
    expect(lines.push("MATHBOT RE")).toEqual([]);
    expect(lines.push("ADY\r\nVERSION 3.0\rPOS X=NA Y=1 Z=2\n")).toEqual([
      "MATHBOT READY",
      "VERSION 3.0",
      "POS X=NA Y=1 Z=2",
    ]);
  });
  it("valida telemetría y conserva referencias desconocidas", () => {
    expect(parseDashboardLine("POS X=NA Y=1 Z=2")).toEqual({
      type: "position",
      x: null,
      y: 1,
      z: 2,
    });
    expect(
      parseDashboardLine("STATUS ARM=0 MOV=1 IMAN=0 AUTO=0 RESTANTE_MS=42"),
    ).toEqual({
      type: "status",
      armed: false,
      moving: true,
      magnet: false,
      automatic: false,
      remainingMs: 42,
    });
    expect(parseDashboardLine("LIMIT X=2 Y=0")).toEqual({
      type: "unknown",
      raw: "LIMIT X=2 Y=0",
    });
  });
  it("estima pulsos y presupuesto sin confundir duración total", () => {
    expect(dashboardProfile.limits).toEqual({ x: 237, y: 295, z: 48 });
    expect(estimateMagnetMove({ x: 0, y: 0, z: 0 }, { x: 1, y: 0, z: 0 })).toBe(
      1300,
    );
    expect(estimateMagnetMove({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 })).toBe(
      0,
    );
    expect(
      estimateTransport({ x: 0, y: 0, z: 1 }, { x: 1, y: 0, z: 1 }, 0),
    ).toBe(20300);
    expect(() =>
      estimateTransport({ x: 0, y: 0, z: 1 }, { x: 1, y: 0, z: 1 }, 1),
    ).toThrow();
    expect(() =>
      estimateTransport({ x: 0, y: 0, z: 1 }, { x: 1, y: 0, z: 1 }, 0.9999),
    ).toThrow();
  });
});

it("STATUS concurrente no confunde su POS con el terminal del movimiento", async () => {
  let receive: (line: string) => void = () => {};
  const sent: string[] = [];
  const transport: Transport = {
    open: async () => {},
    close: async () => {},
    read: (f) => {
      receive = f;
    },
    write: async (c) => {
      sent.push(c);
    },
  };
  const adapter = new DashboardDiagnostic(
    transport,
    () => {},
    () => {},
  );
  await adapter.open();
  receive("MATHBOT READY");
  receive("VERSION 3.0");
  receive("UNITS MM");
  receive("MAX X=237 Y=295 Z=48");
  const snapshot = async (armed: number) => {
    const p = adapter.query("STATUS");
    receive(`STATUS ARM=${armed} MOV=0 IMAN=0 AUTO=0 RESTANTE_MS=0`);
    receive("POS X=1.000 Y=1.000 Z=1.000");
    receive("LIMIT X=0 Y=0");
    receive("SENSOR METAL=0");
    receive("OK STATUS");
    await p;
  };
  await snapshot(0);
  const arm = adapter.arm(true);
  receive("OK ARM");
  await arm;
  await snapshot(1);
  const movement = adapter.moveRelative("x", 1);
  receive("EVENT MOVIMIENTO_INICIADO");
  const status = adapter.query("STATUS");
  receive("STATUS ARM=1 MOV=1 IMAN=0 AUTO=0 RESTANTE_MS=0");
  receive("POS X=1.500 Y=1.000 Z=1.000");
  receive("LIMIT X=0 Y=0");
  receive("SENSOR METAL=0");
  receive("OK STATUS");
  await status;
  receive("OK MOVE");
  expect(adapter.isActing).toBe(true);
  receive("POS X=2.000 Y=1.000 Z=1.000");
  receive("OK MOVE");
  await movement;
  expect(adapter.position?.x).toBe(2);
  expect(sent.slice(-2)).toEqual(["X+1", "STATUS"]);
  await snapshot(1);
  const completedFirst = adapter.moveRelative("x", 1);
  const delayedStatus = adapter.query("STATUS");
  receive("POS X=2.000 Y=1.000 Z=1.000");
  receive("OK MOVE");
  await completedFirst;
  await expect(adapter.query("PING")).rejects.toThrow();
  receive("STATUS ARM=1 MOV=0 IMAN=0 AUTO=0 RESTANTE_MS=0");
  receive("POS X=2.000 Y=1.000 Z=1.000");
  receive("LIMIT X=0 Y=0");
  receive("SENSOR METAL=0");
  receive("OK STATUS");
  await delayedStatus;
  const interrupted = adapter.moveRelative("x", 1),
    interruptedResult = expect(interrupted).rejects.toThrow();
  const pendingStatus = adapter.query("STATUS"),
    statusResult = expect(pendingStatus).rejects.toThrow();
  receive("EVENT STOP");
  await Promise.all([interruptedResult, statusResult]);
  expect(adapter.isFailed).toBe(true);
  await adapter.close();
});

it("planifica segmentos XY o Z sin cambiar movimientos combinados", () => {
  const start = { x: 1, y: 1, z: 1 };
  expect(planDashboardProgram("G90\nG1 X2 Y3 F600\nG1 Z2", start)).toEqual([
    "G1 X2 Y3",
    "G1 Z2",
  ]);
  expect(() => planDashboardProgram("G1 X2 Z2", start)).toThrow(/separado/i);
  expect(planDashboardProgram("G1 X2 Z1", start)).toEqual(["G1 X2 Y1"]);
  expect(() => planDashboardProgram("G2 X2 Y3", start)).toThrow();
  expect(planDashboardProgram("G1 X1.002", { x: 0, y: 0, z: 0 })).toEqual([
    "G1 X1 Y0",
  ]);
  expect(planDashboardProgram("G1 X0.001", { x: 0, y: 0, z: 0 })).toEqual([]);
  expect(
    planDashboardProgram(
      "G1 X-1 Y0",
      { x: 10, y: 10, z: 0 },
      {
        scale: 1,
        rotationDeg: 0,
        offset: { x: 10, y: 10, z: 0 },
        zDirection: 1,
      },
    ),
  ).toEqual(["G1 X9 Y10"]);
  expect(
    planDashboardProgram(
      "G1 X1 Y0\nG1 Z-1",
      { x: 10, y: 10, z: 10 },
      {
        scale: 2,
        rotationDeg: 90,
        offset: { x: 10, y: 10, z: 10 },
        zDirection: -1,
      },
    ),
  ).toEqual(["G1 X10 Y12", "G1 Z12"]);
  expect(
    planDashboardProgram(
      "G1 X1 Y0",
      { x: 1, y: 0, z: 0 },
      {
        scale: 1,
        rotationDeg: 180,
        offset: { x: 1, y: 0, z: 0 },
        zDirection: 1,
      },
    ),
  ).toEqual(["G1 X0 Y0"]);
  expect(
    planDashboardProgram(
      "G1 X1 Y0",
      { x: 0, y: 1, z: 0 },
      {
        scale: 1,
        rotationDeg: 270,
        offset: { x: 0, y: 1, z: 0 },
        zDirection: 1,
      },
    ),
  ).toEqual(["G1 X0 Y0"]);
  expect(
    planDashboardProgram(
      "G1 X1",
      { x: 7, y: 0, z: 0 },
      {
        scale: 1,
        rotationDeg: 0,
        offset: { x: 5, y: 0, z: 0 },
        headOffset: { x: 2, y: 0, z: 0 },
        zDirection: 1,
      },
    ),
  ).toEqual(["G1 X8 Y0"]);
  expect(() =>
    planDashboardProgram(
      "G1 X1.001 Y0",
      { x: 1, y: 0, z: 0 },
      {
        scale: 1,
        rotationDeg: 180,
        offset: { x: 1, y: 0, z: 0 },
        zDirection: 1,
      },
    ),
  ).toThrow();
});

it("consulta sin esperar OK genérico ni enviar comandos Marlin", async () => {
  let receive: (line: string) => void = () => {};
  const sent: string[] = [];
  const transport: Transport = {
    open: async () => {},
    close: async () => {},
    read: (line) => {
      receive = line;
    },
    write: async (command) => {
      sent.push(command);
      queueMicrotask(() => {
        if (command === "PING") receive("PONG");
        if (command === "STATUS") {
          receive("STATUS ARM=0 MOV=0 IMAN=0 AUTO=0 RESTANTE_MS=0");
          receive("POS X=NA Y=NA Z=NA");
          receive("LIMIT X=0 Y=0");
          receive("SENSOR METAL=0");
          receive("OK STATUS");
        }
      });
    },
  };
  const adapter = new DashboardDiagnostic(
    transport,
    () => {},
    () => {},
  );
  await adapter.open();
  await adapter.query("PING");
  await adapter.query("STATUS");
  expect(sent).toEqual(["PING", "STATUS"]);
  expect(adapter.status?.armed).toBe(false);
  await adapter.close();
});

it("exige banner completo y no publica STATUS incompleto", async () => {
  let receive: (line: string) => void = () => {};
  const transport: Transport = {
    open: async () => {},
    close: async () => {},
    read: (f) => {
      receive = f;
    },
    write: async () => {},
  };
  const adapter = new DashboardDiagnostic(
    transport,
    () => {},
    () => {},
  );
  await adapter.open();
  receive("MATHBOT READY");
  receive("VERSION 3.0");
  expect(adapter.identified).toBe(false);
  receive("UNITS MM");
  receive("MAX X=237 Y=295 Z=48");
  expect(adapter.identified).toBe(true);
  const query = adapter.query("STATUS");
  receive("STATUS ARM=1 MOV=0 IMAN=0 AUTO=0 RESTANTE_MS=0");
  expect(adapter.status).toBeUndefined();
  receive("POS X=NA Y=NA Z=NA");
  receive("LIMIT X=0 Y=0");
  receive("SENSOR METAL=0");
  receive("OK STATUS");
  await query;
  expect(adapter.status?.armed).toBe(true);
  await adapter.close();
});

it("STATUS fuera de orden invalida la sesión sin publicar datos", async () => {
  let receive: (line: string) => void = () => {};
  const transport: Transport = {
    open: async () => {},
    close: async () => {},
    read: (f) => {
      receive = f;
    },
    write: async () => {},
  };
  const adapter = new DashboardDiagnostic(
    transport,
    () => {},
    () => {},
  );
  await adapter.open();
  const query = adapter.query("STATUS");
  const rejection = expect(query).rejects.toThrow();
  receive("STATUS ARM=0 MOV=0 IMAN=0 AUTO=0 RESTANTE_MS=0");
  receive("LIMIT X=0 Y=0");
  expect(adapter.isFailed).toBe(true);
  await rejection;
  expect(adapter.status).toBeUndefined();
  await adapter.close();
});

it("ARM exige identidad, STATUS completo y consentimiento explícito", async () => {
  let receive: (line: string) => void = () => {};
  const sent: string[] = [];
  const transport: Transport = {
    open: async () => {},
    close: async () => {},
    read: (f) => {
      receive = f;
    },
    write: async (cmd) => {
      sent.push(cmd);
      if (cmd === "ARM") queueMicrotask(() => receive("OK ARM"));
    },
  };
  const adapter = new DashboardDiagnostic(
    transport,
    () => {},
    () => {},
  );
  await adapter.open();
  await expect(adapter.arm(true)).rejects.toThrow();
  receive("MATHBOT READY");
  receive("VERSION 3.0");
  receive("UNITS MM");
  receive("MAX X=237 Y=295 Z=48");
  const status = adapter.query("STATUS");
  receive("STATUS ARM=0 MOV=0 IMAN=0 AUTO=0 RESTANTE_MS=0");
  receive("POS X=NA Y=NA Z=NA");
  receive("LIMIT X=0 Y=0");
  receive("SENSOR METAL=0");
  receive("OK STATUS");
  await status;
  await expect(adapter.arm(false)).rejects.toThrow();
  await adapter.arm(true);
  expect(sent).toEqual(["STATUS", "ARM"]);
  await adapter.close();
});

it("movimiento requiere referencia y espera OK MOVE, no evento de inicio", async () => {
  let receive: (line: string) => void = () => {};
  const sent: string[] = [];
  const transport: Transport = {
    open: async () => {},
    close: async () => {},
    read: (f) => {
      receive = f;
    },
    write: async (cmd) => {
      sent.push(cmd);
    },
  };
  const adapter = new DashboardDiagnostic(
    transport,
    () => {},
    () => {},
  );
  await adapter.open();
  receive("MATHBOT READY");
  receive("VERSION 3.0");
  receive("UNITS MM");
  receive("MAX X=237 Y=295 Z=48");
  const status = adapter.query("STATUS");
  receive("STATUS ARM=0 MOV=0 IMAN=0 AUTO=0 RESTANTE_MS=0");
  receive("POS X=1.000 Y=NA Z=NA");
  receive("LIMIT X=0 Y=0");
  receive("SENSOR METAL=0");
  receive("OK STATUS");
  await status;
  const arm = adapter.arm(true);
  receive("OK ARM");
  await arm;
  const refreshed = adapter.query("STATUS");
  receive("STATUS ARM=1 MOV=0 IMAN=0 AUTO=0 RESTANTE_MS=0");
  receive("POS X=1.000 Y=NA Z=NA");
  receive("LIMIT X=0 Y=0");
  receive("SENSOR METAL=0");
  receive("OK STATUS");
  await refreshed;
  await expect(adapter.moveRelative("y", 1)).rejects.toThrow();
  const movement = adapter.moveRelative("x", 1);
  receive("EVENT MOVIMIENTO_INICIADO");
  receive("POS X=2.000 Y=NA Z=NA");
  receive("OK MOVE");
  await movement;
  expect(sent).toEqual(["STATUS", "ARM", "STATUS", "X+1"]);
  await adapter.close();
});

it("homing requiere autorización y confirma OK HOME", async () => {
  let receive: (line: string) => void = () => {};
  const transport: Transport = {
    open: async () => {},
    close: async () => {},
    read: (f) => {
      receive = f;
    },
    write: async () => {},
  };
  const adapter = new DashboardDiagnostic(
    transport,
    () => {},
    () => {},
  );
  await adapter.open();
  await expect(adapter.reference("HX-", true)).rejects.toThrow();
  receive("MATHBOT READY");
  receive("VERSION 3.0");
  receive("UNITS MM");
  receive("MAX X=237 Y=295 Z=48");
  const snapshot = async (armed: number) => {
    const p = adapter.query("STATUS");
    receive(`STATUS ARM=${armed} MOV=0 IMAN=0 AUTO=0 RESTANTE_MS=0`);
    receive("POS X=NA Y=NA Z=NA");
    receive("LIMIT X=0 Y=0");
    receive("SENSOR METAL=0");
    receive("OK STATUS");
    await p;
  };
  await snapshot(0);
  const arm = adapter.arm(true);
  receive("OK ARM");
  await arm;
  await snapshot(1);
  const home = adapter.reference("HX-", true);
  receive("EVENT HOME_BUSCANDO");
  receive("POS X=0.000 Y=NA Z=NA");
  receive("OK HOME");
  await home;
  await adapter.close();
});

it("DRY físico requiere confirmación y solo termina con OK DRY", async () => {
  let receive: (line: string) => void = () => {};
  const sent: string[] = [];
  const transport: Transport = {
    open: async () => {},
    close: async () => {},
    read: (f) => {
      receive = f;
    },
    write: async (c) => {
      sent.push(c);
    },
  };
  const adapter = new DashboardDiagnostic(
    transport,
    () => {},
    () => {},
  );
  await adapter.open();
  receive("MATHBOT READY");
  receive("VERSION 3.0");
  receive("UNITS MM");
  receive("MAX X=237 Y=295 Z=48");
  const snapshot = async (armed: number) => {
    const p = adapter.query("STATUS");
    receive(`STATUS ARM=${armed} MOV=0 IMAN=0 AUTO=0 RESTANTE_MS=0`);
    receive("POS X=1.000 Y=1.000 Z=1.000");
    receive("LIMIT X=0 Y=0");
    receive("SENSOR METAL=0");
    receive("OK STATUS");
    await p;
  };
  await snapshot(0);
  const arm = adapter.arm(true);
  receive("OK ARM");
  await arm;
  await snapshot(1);
  const a = { x: 1, y: 1, z: 1 },
    b = { x: 2, y: 1, z: 1 };
  await expect(adapter.dry(a, b, 0, false)).rejects.toThrow();
  const dry = adapter.dry(a, b, 0, true);
  receive("ESTIMADO_IMAN_MS=20300");
  expect(adapter.firmwareMagnetEstimateMs).toBe(20300);
  receive("EVENT DRY_INICIADO");
  receive("POS X=2.000 Y=1.000 Z=0.000");
  receive("OK DRY");
  await dry;
  expect(sent.at(-1)).toBe("DRY 1 1 1 2 1 1 0");
  await adapter.close();
});

it("parada sin identidad no escribe y un STOP asíncrono invalida estado", async () => {
  let receive: (line: string) => void = () => {};
  const sent: string[] = [];
  const transport: Transport = {
    open: async () => {},
    close: async () => {},
    read: (f) => {
      receive = f;
    },
    write: async (c) => {
      sent.push(c);
    },
  };
  const adapter = new DashboardDiagnostic(
    transport,
    () => {},
    () => {},
  );
  await adapter.open();
  await expect(adapter.emergency()).rejects.toThrow();
  expect(sent).toEqual([]);
  receive("MATHBOT READY");
  receive("VERSION 3.0");
  receive("UNITS MM");
  receive("MAX X=237 Y=295 Z=48");
  const pending = adapter.query("STATUS");
  const rejected = expect(pending).rejects.toThrow();
  receive("EVENT STOP");
  expect(adapter.isFailed).toBe(true);
  await rejected;
  await expect(adapter.query("PING")).rejects.toThrow();
  await adapter.close();
});

it("M3 requiere autorización y M5 confirma apagado", async () => {
  let receive: (line: string) => void = () => {};
  const sent: string[] = [];
  const transport: Transport = {
    open: async () => {},
    close: async () => {},
    read: (f) => {
      receive = f;
    },
    write: async (c) => {
      sent.push(c);
    },
  };
  const adapter = new DashboardDiagnostic(
    transport,
    () => {},
    () => {},
  );
  await adapter.open();
  receive("MATHBOT READY");
  receive("VERSION 3.0");
  receive("UNITS MM");
  receive("MAX X=237 Y=295 Z=48");
  const snapshot = async (armed: number) => {
    const p = adapter.query("STATUS");
    receive(`STATUS ARM=${armed} MOV=0 IMAN=0 AUTO=0 RESTANTE_MS=0`);
    receive("POS X=1.000 Y=1.000 Z=1.000");
    receive("LIMIT X=0 Y=0");
    receive("SENSOR METAL=0");
    receive("OK STATUS");
    await p;
  };
  await snapshot(0);
  const arm = adapter.arm(true);
  receive("OK ARM");
  await arm;
  await snapshot(1);
  const on = adapter.magnetOn(true);
  receive("OK M3");
  await Promise.resolve();
  expect(adapter.mayBeMagnetOn).toBe(true);
  receive("STATUS ARM=1 MOV=0 IMAN=1 AUTO=0 RESTANTE_MS=29999");
  receive("POS X=1.000 Y=1.000 Z=1.000");
  receive("LIMIT X=0 Y=0");
  receive("SENSOR METAL=0");
  receive("OK STATUS");
  await on;
  expect(adapter.position?.x).toBe(1);
  const off = adapter.magnetOff();
  receive("OK M5");
  await off;
  expect(adapter.mayBeMagnetOn).toBe(false);
  expect(sent.slice(-3)).toEqual(["M3", "STATUS", "M5"]);
  await adapter.close();
});

it("movimiento con imán exige presupuesto conservador y STATUS reciente", async () => {
  let receive: (line: string) => void = () => {};
  const sent: string[] = [];
  const transport: Transport = {
    open: async () => {},
    close: async () => {},
    read: (f) => {
      receive = f;
    },
    write: async (c) => {
      sent.push(c);
    },
  };
  const adapter = new DashboardDiagnostic(
    transport,
    () => {},
    () => {},
  );
  await adapter.open();
  receive("MATHBOT READY");
  receive("VERSION 3.0");
  receive("UNITS MM");
  receive("MAX X=237 Y=295 Z=48");
  const snap = async (armed: number, magnet: number, remaining: number) => {
    const p = adapter.query("STATUS");
    receive(
      `STATUS ARM=${armed} MOV=0 IMAN=${magnet} AUTO=0 RESTANTE_MS=${remaining}`,
    );
    receive("POS X=1.000 Y=1.000 Z=1.000");
    receive("LIMIT X=0 Y=0");
    receive("SENSOR METAL=0");
    receive("OK STATUS");
    await p;
  };
  await snap(0, 0, 0);
  const arm = adapter.arm(true);
  receive("OK ARM");
  await arm;
  await snap(1, 1, 2000);
  await expect(adapter.moveRelative("x", 1)).rejects.toThrow();
  await snap(1, 1, 10000);
  const move = adapter.moveRelative("x", 1);
  receive("POS X=2.000 Y=1.000 Z=1.000");
  receive("OK MOVE");
  await move;
  expect(sent.at(-1)).toBe("X+1");
  await adapter.close();
});

it("parada informa por separado transmisión y eventos confirmados", async () => {
  let receive: (line: string) => void = () => {};
  const sent: string[] = [];
  const transport: Transport = {
    open: async () => {},
    close: async () => {},
    read: (f) => {
      receive = f;
    },
    write: async (c) => {
      sent.push(c);
    },
  };
  const adapter = new DashboardDiagnostic(
    transport,
    () => {},
    () => {},
  );
  await adapter.open();
  receive("MATHBOT READY");
  receive("VERSION 3.0");
  receive("UNITS MM");
  receive("MAX X=237 Y=295 Z=48");
  await adapter.emergency();
  expect(adapter.stopState).toBe("transmitida");
  receive("EVENT STOP");
  receive("ERR REFERENCIAS_INVALIDADAS");
  expect(adapter.stopState).toBe("confirmada");
  expect(sent).toEqual(["!"]);
  await adapter.close();
});

it("Web Serial delimita el carácter prioritario en el cable", async () => {
  let wire = "";
  const port = {
    open: async () => {},
    close: async () => {},
    writable: new WritableStream<Uint8Array>({
      write(bytes) {
        wire += new TextDecoder().decode(bytes);
      },
    }),
  } as unknown as SerialPort;
  const transport = new WebSerialTransport(port);
  await transport.open(115200);
  await transport.write("!");
  await transport.close();
  expect(wire).toBe("!\n");
});

it("OFF exige asegurar Z y acepta sus eventos de invalidación antes de OK", async () => {
  let receive: (line: string) => void = () => {};
  const transport: Transport = {
    open: async () => {},
    close: async () => {},
    read: (f) => {
      receive = f;
    },
    write: async () => {},
  };
  const adapter = new DashboardDiagnostic(
    transport,
    () => {},
    () => {},
  );
  await adapter.open();
  receive("MATHBOT READY");
  receive("VERSION 3.0");
  receive("UNITS MM");
  receive("MAX X=237 Y=295 Z=48");
  await expect(adapter.off(false)).rejects.toThrow();
  const off = adapter.off(true);
  receive("EVENT STOP");
  receive("ERR REFERENCIAS_INVALIDADAS");
  receive("OK OFF");
  await off;
  expect(adapter.identified).toBe(false);
  await adapter.close();
});

it("pérdida durante M3 conserva incertidumbre del imán y marca enlace perdido", async () => {
  let receive: (line: string) => void = () => {},
    disconnect: (error?: unknown) => void = () => {};
  const transport: Transport = {
    open: async () => {},
    close: async () => {},
    read: (f, end) => {
      receive = f;
      disconnect = end;
    },
    write: async () => {},
  };
  const adapter = new DashboardDiagnostic(
    transport,
    () => {},
    () => {},
  );
  await adapter.open();
  receive("MATHBOT READY");
  receive("VERSION 3.0");
  receive("UNITS MM");
  receive("MAX X=237 Y=295 Z=48");
  const snapshot = async (armed: number) => {
    const p = adapter.query("STATUS");
    receive(`STATUS ARM=${armed} MOV=0 IMAN=0 AUTO=0 RESTANTE_MS=0`);
    receive("POS X=1.000 Y=1.000 Z=1.000");
    receive("LIMIT X=0 Y=0");
    receive("SENSOR METAL=0");
    receive("OK STATUS");
    await p;
  };
  await snapshot(0);
  const arm = adapter.arm(true);
  receive("OK ARM");
  await arm;
  await snapshot(1);
  const on = adapter.magnetOn(true);
  const rejected = expect(on).rejects.toThrow();
  disconnect(Error("USB"));
  await rejected;
  expect(adapter.linkLost).toBe(true);
  expect(adapter.mayBeMagnetOn).toBe(true);
  await adapter.close();
});

it("movimiento absoluto rechaza XYZ combinado", async () => {
  let receive: (line: string) => void = () => {};
  const sent: string[] = [];
  const transport: Transport = {
    open: async () => {},
    close: async () => {},
    read: (f) => {
      receive = f;
    },
    write: async (c) => {
      sent.push(c);
    },
  };
  const adapter = new DashboardDiagnostic(
    transport,
    () => {},
    () => {},
  );
  await adapter.open();
  receive("MATHBOT READY");
  receive("VERSION 3.0");
  receive("UNITS MM");
  receive("MAX X=237 Y=295 Z=48");
  const snapshot = async (armed: number) => {
    const p = adapter.query("STATUS");
    receive(`STATUS ARM=${armed} MOV=0 IMAN=0 AUTO=0 RESTANTE_MS=0`);
    receive("POS X=1.000 Y=1.000 Z=1.000");
    receive("LIMIT X=0 Y=0");
    receive("SENSOR METAL=0");
    receive("OK STATUS");
    await p;
  };
  await snapshot(0);
  const arm = adapter.arm(true);
  receive("OK ARM");
  await arm;
  await snapshot(1);
  await expect(adapter.moveAbsolute({ x: 2, y: 1, z: 2 })).rejects.toThrow();
  const move = adapter.moveAbsolute({ x: 2, y: 3, z: 1 });
  receive("POS X=2.000 Y=3.000 Z=1.000");
  receive("OK MOVE");
  await move;
  expect(sent.at(-1)).toBe("G1 X2 Y3");
  await adapter.close();
});

it("ajuste J solo permite eje sin referencia y respeta máximo de Z", async () => {
  let receive: (line: string) => void = () => {};
  const sent: string[] = [];
  const transport: Transport = {
    open: async () => {},
    close: async () => {},
    read: (f) => {
      receive = f;
    },
    write: async (c) => {
      sent.push(c);
    },
  };
  const adapter = new DashboardDiagnostic(
    transport,
    () => {},
    () => {},
  );
  await adapter.open();
  receive("MATHBOT READY");
  receive("VERSION 3.0");
  receive("UNITS MM");
  receive("MAX X=237 Y=295 Z=48");
  const snapshot = async (armed: number) => {
    const p = adapter.query("STATUS");
    receive(`STATUS ARM=${armed} MOV=0 IMAN=0 AUTO=0 RESTANTE_MS=0`);
    receive("POS X=1.000 Y=NA Z=NA");
    receive("LIMIT X=0 Y=0");
    receive("SENSOR METAL=0");
    receive("OK STATUS");
    await p;
  };
  await snapshot(0);
  const arm = adapter.arm(true);
  receive("OK ARM");
  await arm;
  await snapshot(1);
  await expect(adapter.jogUnreferenced("x", 1, true)).rejects.toThrow();
  await expect(adapter.jogUnreferenced("z", 10, true)).rejects.toThrow();
  const jog = adapter.jogUnreferenced("z", -1, true);
  receive("POS X=1.000 Y=NA Z=NA");
  receive("OK MOVE");
  await jog;
  expect(sent.at(-1)).toBe("JZ-1");
  await adapter.close();
});
