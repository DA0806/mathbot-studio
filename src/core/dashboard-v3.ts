import type { Vec } from "./motion";

// Values reported in the project brief; verify them against the original firmware.
export const dashboardProfile = {
  baud: 115200,
  limits: { x: 237, y: 295, z: 48 },
  pulsesPerMm: { x: 200, y: 200, z: 2000 },
  edgeDelayUs: { x: 900, y: 600, z: 900 },
  homeDelayUs: 1500,
  magnetLimitMs: 30000,
} as const;

export class DashboardLines {
  private buffer = "";
  private dropping = false;
  push(chunk: string): string[] {
    const lines: string[] = [];
    for (const char of chunk) {
      if (char === "\r" || char === "\n") {
        if (this.buffer && !this.dropping) lines.push(this.buffer);
        this.buffer = "";
        this.dropping = false;
      } else if (!this.dropping) {
        this.buffer += char;
        if (this.buffer.length > 1024) {
          this.buffer = "";
          this.dropping = true;
        }
      }
    }
    return lines;
  }
}

export type DashboardMessage =
  | { type: "position"; x: number | null; y: number | null; z: number | null }
  | {
      type: "status";
      armed: boolean;
      moving: boolean;
      magnet: boolean;
      automatic: boolean;
      remainingMs: number;
    }
  | { type: "limit"; x: boolean; y: boolean }
  | { type: "sensor"; metal: boolean }
  | { type: "magnetEstimate"; milliseconds: number }
  | { type: "event" | "ok" | "error"; name: string }
  | { type: "banner"; name: string }
  | { type: "unknown"; raw: string };

export function parseDashboardLine(raw: string): DashboardMessage {
  let m: RegExpMatchArray | null;
  const number = "(?:NA|[+-]?(?:\\d+(?:\\.\\d*)?|\\.\\d+))";
  if (
    (m = raw.match(
      new RegExp(`^POS X=(${number}) Y=(${number}) Z=(${number})$`),
    ))
  ) {
    const coord = (v: string) => (v === "NA" ? null : Number(v));
    const [x, y, z] = m.slice(1).map(coord);
    if ([x, y, z].every((v) => v === null || Number.isFinite(v)))
      return { type: "position", x, y, z };
  }
  if (
    (m = raw.match(
      /^STATUS ARM=([01]) MOV=([01]) IMAN=([01]) AUTO=([01]) RESTANTE_MS=(\d+)$/,
    ))
  ) {
    const remainingMs = Number(m[5]);
    if (Number.isSafeInteger(remainingMs))
      return {
        type: "status",
        armed: m[1] === "1",
        moving: m[2] === "1",
        magnet: m[3] === "1",
        automatic: m[4] === "1",
        remainingMs,
      };
  }
  if ((m = raw.match(/^LIMIT X=([01]) Y=([01])$/)))
    return { type: "limit", x: m[1] === "1", y: m[2] === "1" };
  if ((m = raw.match(/^SENSOR METAL=([01])$/)))
    return { type: "sensor", metal: m[1] === "1" };
  if ((m = raw.match(/^ESTIMADO_IMAN_MS=(\d+)$/))) {
    const milliseconds = Number(m[1]);
    if (Number.isSafeInteger(milliseconds) && milliseconds <= 0xffffffff)
      return { type: "magnetEstimate", milliseconds };
  }
  if ((m = raw.match(/^(EVENT|OK|ERR) ([A-Z0-9_]+)$/)))
    return {
      type: m[1] === "EVENT" ? "event" : m[1] === "OK" ? "ok" : "error",
      name: m[2],
    };
  if (
    [
      "MATHBOT READY",
      "VERSION 3.0",
      "UNITS MM",
      "MAX X=237 Y=295 Z=48",
      "PONG",
    ].includes(raw)
  )
    return { type: "banner", name: raw };
  return { type: "unknown", raw };
}

function validatePosition(p: Vec) {
  for (const axis of ["x", "y", "z"] as const) {
    if (
      !Number.isFinite(p[axis]) ||
      p[axis] < 0 ||
      p[axis] > dashboardProfile.limits[axis]
    )
      throw Error("Posición fuera del área");
  }
}
// AVR float is 32-bit; conversion rounds half away from zero.
export function pulses(axis: keyof Vec, value: number) {
  const scaled = Math.fround(
    Math.fround(value) * dashboardProfile.pulsesPerMm[axis],
  );
  return Math.trunc(Math.fround(scaled + (scaled >= 0 ? 0.5 : -0.5)));
}
export function estimateMagnetMove(from: Vec, to: Vec): number {
  validatePosition(from);
  validatePosition(to);
  const max = Math.max(
    ...(["x", "y", "z"] as const).map((axis) =>
      Math.abs(pulses(axis, from[axis]) - pulses(axis, to[axis])),
    ),
  );
  return max === 0 ? 0 : max * 4 + 500;
}
export function estimateTransport(a: Vec, b: Vec, safeZ: number): number {
  validatePosition(a);
  validatePosition(b);
  if (
    !Number.isFinite(safeZ) ||
    safeZ < 0 ||
    safeZ >= a.z ||
    safeZ >= b.z ||
    pulses("z", safeZ) >= pulses("z", a.z) ||
    pulses("z", safeZ) >= pulses("z", b.z)
  )
    throw Error("Altura segura inválida");
  const raisedA = { ...a, z: safeZ },
    raisedB = { ...b, z: safeZ };
  return (
    estimateMagnetMove(a, raisedA) +
    estimateMagnetMove(raisedA, raisedB) +
    estimateMagnetMove(raisedB, b) +
    2000
  );
}
