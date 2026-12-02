import { CommandQueue, type Transport } from "./serial";
import type { Vec } from "./motion";
import { readProfile, type PhysicalProfile } from "./physical-profile";
import { parseGcode } from "./gcode";

/** One owner for all serial reads and all acknowledged commands. */
export class MarlinDiagnostic {
  private readonly queue: CommandQueue;
  private identity = "";
  private capture: string[] | null = null;
  private recognized = false;
  private designated = false;
  private emergencyCap = false;
  private deviceHash = "";
  private motion = false;
  private baud = 0;
  private phase: "opening" | "startup" | "active" | "stopping" | "closed" =
    "opening";
  private closing?: Promise<void>;
  private emergencyPending?: Promise<void>;
  private busy = false;
  private armed?: PhysicalProfile;
  private pose?: Vec;
  private generation = 0;
  constructor(
    private readonly transport: Transport,
    private readonly log: (line: string) => void,
    private readonly onFailure: (reason: string) => void = () => {},
    private readonly startupGraceMs = 2000,
  ) {
    this.queue = new CommandQueue(async (command) => {
      this.log("TX · " + command);
      await this.transport.write(command);
    });
  }
  private invalidate() {
    this.armed = undefined;
    this.pose = undefined;
    this.generation++;
  }
  private fail(reason: string) {
    this.invalidate();
    this.queue.fail(reason);
    this.recognized = false;
    this.phase = "closed";
    this.onFailure(reason);
  }
  private async command(command: string, timeout = 3000) {
    this.capture = [];
    try {
      await this.queue.send(command, timeout);
      return this.capture.join("\n");
    } catch (e) {
      if (this.phase !== "stopping" && this.phase !== "closed")
        this.fail((e as Error).message);
      throw e;
    } finally {
      this.capture = null;
    }
  }
  private async exclusive<T>(fn: () => Promise<T>): Promise<T> {
    if (this.phase !== "active" || this.busy)
      throw Error("Sesión ocupada o cerrada");
    this.busy = true;
    try {
      return await fn();
    } finally {
      this.busy = false;
    }
  }
  async open(baud: number) {
    this.baud = baud;
    await this.transport.open(baud);
    this.phase = "startup";
    this.transport.read(
      (line) => {
        this.log("RX · " + line);
        if (/^start\s*$/i.test(line)) {
          if (
            this.phase !== "startup" &&
            this.phase !== "stopping" &&
            this.phase !== "closed"
          )
            this.fail("Reinicio inesperado");
          return;
        }
        if (
          /^(?:error|resend|rs\s*:)|(?:echo:\s*)?home\b.*\bfirst\b|homing\s+failed/i.test(
            line,
          ) &&
          !this.capture &&
          this.phase === "active"
        ) {
          this.fail(line);
          return;
        }
        if (this.capture && !/^ok(?:\s|$)/i.test(line)) this.capture.push(line);
        this.queue.receive(line);
      },
      () => {
        if (this.phase !== "stopping" && this.phase !== "closed")
          this.fail("Desconexión: el movimiento aceptado podría continuar");
      },
    );
    await new Promise<void>((resolve) =>
      setTimeout(resolve, this.startupGraceMs),
    );
    if (this.phase !== "startup")
      throw Error("Sesión cerrada durante el arranque");
    this.phase = "active";
    this.identity = await this.command("M115");
    this.recognized = /FIRMWARE_NAME:.*MARLIN/i.test(this.identity);
    this.designated =
      this.recognized &&
      /FIRMWARE_NAME:[^\r\n]*\b2\.1\.3\b/i.test(this.identity) &&
      /\bMACHINE_TYPE:MATHBOT-XYZ(?:\s|$)/i.test(this.identity);
    this.emergencyCap = /(?:^|\n)Cap:EMERGENCY_PARSER:1(?:\s|$)/i.test(
      this.identity,
    );
    if (this.designated) {
      const response = await this.command("M790");
      const matches = [
        ...response.matchAll(
          /(?:^|\n)MATHBOT:1 PROFILE:([a-f0-9]{64}|UNVALIDATED) MOTION:([01]) AUX:([01])\s*(?=\n|$)/gi,
        ),
      ];
      if (matches.length === 1) {
        this.deviceHash = matches[0][1].toLowerCase();
        this.motion = matches[0][2] === "1";
      }
    }
    return this.identity;
  }
  get physicalStatus() {
    return {
      designated: this.designated,
      emergency: this.emergencyCap,
      hash: this.deviceHash,
      motion: this.motion,
      armed: !!this.armed,
      pose: this.pose && { ...this.pose },
      busy: this.busy,
    };
  }
  async position() {
    return this.exclusive(async () => {
      if (!this.recognized) throw Error("Firmware no reconocido");
      return this.command("M114");
    });
  }
  async endstops() {
    return this.exclusive(async () => {
      if (!this.recognized) throw Error("Firmware no reconocido");
      return this.command("M119");
    });
  }
  async authorize(bytes: Uint8Array, confirmed: boolean) {
    this.invalidate();
    const gen = this.generation;
    const { profile, hash } = await readProfile(bytes.slice());
    if (gen !== this.generation)
      throw Error("Sesión invalidada durante la revisión");
    if (
      this.phase !== "active" ||
      this.busy ||
      !confirmed ||
      this.baud !== 115200 ||
      !this.designated ||
      !this.emergencyCap ||
      !this.motion ||
      !/^[a-f0-9]{64}$/.test(hash) ||
      hash !== this.deviceHash
    )
      throw Error(
        "Autorización denegada: identidad, capacidad, velocidad, perfil o confirmación no coinciden",
      );
    this.armed = structuredClone(profile);
  }
  disarm() {
    this.invalidate();
  }
  private async reportPosition(expected: Vec, p: PhysicalProfile) {
    const response = await this.command("M114");
    const m = response.match(
      /(?:^|\n)\s*X:\s*(-?\d+(?:\.\d+)?)\s+Y:\s*(-?\d+(?:\.\d+)?)\s+Z:\s*(-?\d+(?:\.\d+)?)/i,
    );
    if (!m) throw Error("M114 no devolvió coordenadas válidas");
    const result = { x: +m[1], y: +m[2], z: +m[3] };
    for (const k of ["x", "y", "z"] as const)
      if (
        !Number.isFinite(result[k]) ||
        Math.abs(result[k] - expected[k]) >
          Math.max(0.05, 1 / p.calibration.axes[k].steps_per_mm)
      )
        throw Error("M114 difiere del destino esperado");
    return result;
  }
  async home() {
    return this.exclusive(async () => {
      const p = this.armed;
      if (!p) throw Error("Autoriza la sesión antes de referenciar");
      const gen = this.generation;
      try {
        const stops = await this.command("M119");
        for (const k of ["x", "y", "z"] as const) {
          const name =
            k + (p.calibration.axes[k].home_direction < 0 ? "_min" : "_max");
          if (
            !new RegExp(
              `(?:^|\\n)\\s*${name}:\\s*(?:open|TRIGGERED)\\s*(?=\\n|$)`,
              "i",
            ).test(stops)
          )
            throw Error(`M119 no informa el final ${name}`);
        }
        for (const cmd of ["G21", "G90", "G92.1", "G28", "M400"])
          await this.command(cmd, 120000);
        const expected = Object.fromEntries(
          (["x", "y", "z"] as const).map((k) => [
            k,
            p.calibration.axes[k].home_direction < 0
              ? 0
              : p.calibration.axes[k].travel_mm,
          ]),
        ) as Vec;
        const actual = await this.reportPosition(expected, p);
        if (gen !== this.generation) throw Error("Sesión invalidada");
        this.pose = actual;
      } catch (e) {
        this.invalidate();
        throw e;
      }
    });
  }
  private validateMove(
    from: Vec,
    target: Vec,
    feed: number,
    p: PhysicalProfile,
  ) {
    const axes = ["x", "y", "z"] as const;
    if (
      !Number.isFinite(feed) ||
      feed <= 0 ||
      feed >= 1e9 ||
      axes.some(
        (k) =>
          !Number.isFinite(target[k]) ||
          target[k] < 0 ||
          target[k] >= 1e9 ||
          target[k] > p.calibration.axes[k].travel_mm,
      )
    )
      throw Error("Destino o velocidad fuera de límites");
    const length = Math.hypot(...axes.map((k) => target[k] - from[k]));
    if (
      length &&
      axes.some(
        (k) =>
          ((feed / 60) * Math.abs(target[k] - from[k])) / length >
          p.calibration.axes[k].max_feed_mm_s + 1e-9,
      )
    )
      throw Error("Velocidad por eje excedida");
  }
  private normalizedMove(
    from: Vec,
    target: Vec,
    feed: number,
    p: PhysicalProfile,
  ) {
    const decimal = (n: number) => {
      if (!Number.isFinite(n) || Math.abs(n) >= 1e9)
        throw Error("Número fuera de rango");
      return n.toFixed(6).replace(/\.?0+$/, "");
    };
    this.validateMove(from, target, feed, p);
    const x = decimal(target.x),
      y = decimal(target.y),
      z = decimal(target.z),
      f = decimal(feed),
      normalized = { x: +x, y: +y, z: +z };
    this.validateMove(from, normalized, +f, p);
    return { x, y, z, f, normalized };
  }
  private async executeMove(target: Vec, feed: number, p: PhysicalProfile) {
    const from = this.pose;
    if (!from) throw Error("Se requiere homing");
    const { x, y, z, f, normalized } = this.normalizedMove(
      from,
      target,
      feed,
      p,
    );
    const gen = this.generation;
    try {
      await this.command(`G1 X${x} Y${y} Z${z} F${f}`, 120000);
      await this.command("M400", 120000);
      const actual = await this.reportPosition(normalized, p);
      if (gen !== this.generation) throw Error("Sesión invalidada");
      this.pose = actual;
    } catch (e) {
      this.invalidate();
      throw e;
    }
  }
  async move(target: Vec, feed: number) {
    return this.exclusive(async () => {
      const p = this.armed;
      if (!p || !this.pose) throw Error("Se requiere autorización y homing");
      await this.executeMove(target, feed, p);
    });
  }
  async programSegment(
    source: string,
    reviewed: boolean,
    progress: (done: number, total: number) => void = () => {},
  ) {
    return this.exclusive(async () => {
      if (!reviewed)
        throw Error(
          "Confirma la revisión de trayectoria, posición inicial y despeje",
        );
      if (/^\s*;\s*REFERENCIA MATLAB:/im.test(source))
        throw Error(
          "La referencia MATLAB usa alturas simuladas y no está preparada para ejecución física",
        );
      const p = this.armed,
        pose = this.pose;
      if (!p || !pose) throw Error("Se requiere autorización y homing");
      const limits = Object.fromEntries(
        (["x", "y", "z"] as const).map((k) => [
          k,
          p.calibration.axes[k].travel_mm,
        ]),
      ) as Vec;
      const program = parseGcode(
        source,
        pose,
        limits,
        Math.max(
          ...Object.values(p.calibration.axes).map((a) => a.max_feed_mm_s),
        ) * 60,
        p.calibration.work.origin_mm,
      );
      if (!program.segments.length) throw Error("Programa sin movimientos");
      let planned = pose;
      for (const segment of program.segments)
        planned = this.normalizedMove(
          planned,
          segment.to,
          segment.feed,
          p,
        ).normalized;
      for (let i = 0; i < program.segments.length; i++) {
        if (!this.armed || !this.pose) throw Error("Sesión invalidada");
        await this.executeMove(
          program.segments[i].to,
          program.segments[i].feed,
          p,
        );
        progress(i + 1, program.segments.length);
      }
    });
  }
  async emergency() {
    if (this.emergencyPending) return this.emergencyPending;
    const maySend =
      this.phase === "active" && this.designated && this.emergencyCap;
    this.phase = "stopping";
    this.invalidate();
    this.queue.fail("Parada solicitada");
    this.emergencyPending = Promise.resolve().then(async () => {
      let reason =
        "Parada solicitada; acciona también la parada física y verifica la máquina";
      try {
        if (maySend) {
          this.log("TX · M112");
          await Promise.race([
            this.transport.write("M112"),
            new Promise<never>((_, reject) =>
              setTimeout(
                () => reject(Error("tiempo agotado al transmitir M112")),
                1000,
              ),
            ),
          ]);
        }
      } catch (e) {
        reason += "; fallo M112: " + (e as Error).message;
      }
      this.phase = "closed";
      this.onFailure(reason);
    });
    return this.emergencyPending;
  }
  async close() {
    if (this.closing) return this.closing;
    this.closing = (async () => {
      if (this.emergencyPending) await this.emergencyPending;
      this.invalidate();
      this.phase = "closed";
      this.recognized = false;
      this.queue.fail("Sesión cerrada");
      await this.transport.close();
    })();
    return this.closing;
  }
}
