import {
  parseDashboardLine,
  type DashboardMessage,
  dashboardProfile,
  estimateTransport,
  estimateMagnetMove,
} from "./dashboard-v3";
import type { Transport } from "./serial";
import type { Vec } from "./motion";
import {
  planDashboardProgram,
  type DashboardTransform,
} from "./dashboard-plan";

type Query = "PING" | "STATUS" | "POS" | "M119" | "S";
type Status = Extract<DashboardMessage, { type: "status" }>;
type Snapshot = {
  status?: Status;
  position?: Extract<DashboardMessage, { type: "position" }>;
  limits?: Extract<DashboardMessage, { type: "limit" }>;
  sensor?: Extract<DashboardMessage, { type: "sensor" }>;
};
export class DashboardDiagnostic {
  status?: Status;
  position?: Extract<DashboardMessage, { type: "position" }>;
  limits?: Extract<DashboardMessage, { type: "limit" }>;
  sensor?: Extract<DashboardMessage, { type: "sensor" }>;
  identified = false;
  mayBeMagnetOn = false;
  hardwareBusy = false;
  linkLost = false;
  magnetTimedOut = false;
  automaticPhase?: string;
  firmwareMagnetEstimateMs?: number;
  stopState: "ninguna" | "solicitada" | "transmitida" | "confirmada" =
    "ninguna";
  private stopEvent = false;
  private stopInvalidated = false;
  private authorized = false;
  private programRunning = false;
  updatedAt?: number;
  private ready = false;
  private identifiedOnce = false;
  get isFailed() {
    return this.failed;
  }
  get isActing() {
    return (
      this.programRunning ||
      !!this.pending?.terminal ||
      this.pending?.query === "ARM"
    );
  }
  get canQueryStatusDuringAction() {
    return (
      !this.failed &&
      !this.programRunning &&
      !this.statusQuery &&
      ["MOVE", "HOME", "DRY"].includes(this.pending?.terminal ?? "")
    );
  }
  private banner = new Set<string>();
  private pending?: {
    query: string;
    terminal?: string;
    snapshot: Snapshot;
    startedAt: number;
    resolve: () => void;
    reject: (error: Error) => void;
    timer: ReturnType<typeof setTimeout>;
  };
  private failed = false;
  private statusQuery?: {
    snapshot: Snapshot;
    started: boolean;
    startedAt: number;
    resolve: () => void;
    reject: (error: Error) => void;
    timer: ReturnType<typeof setTimeout>;
  };
  constructor(
    private transport: Transport,
    private log: (line: string) => void,
    private changed: () => void,
  ) {}
  async open() {
    await this.transport.open(dashboardProfile.baud);
    this.transport.read(
      (line) => this.receive(line),
      (error) => {
        this.linkLost = true;
        this.fail(`Conexión perdida: ${String(error ?? "desconectado")}`);
      },
    );
  }
  private invalidate() {
    this.status = undefined;
    this.position = undefined;
    this.limits = undefined;
    this.sensor = undefined;
    this.updatedAt = undefined;
    this.identified = false;
    this.authorized = false;
  }
  private fail(reason: string) {
    this.failed = true;
    if (this.automaticPhase && this.automaticPhase !== "DRY_COMPLETADO")
      this.automaticPhase = "ESTADO_DESCONOCIDO";
    this.invalidate();
    if (this.pending) {
      clearTimeout(this.pending.timer);
      this.pending.reject(Error(reason));
      this.pending = undefined;
    }
    if (this.statusQuery) {
      clearTimeout(this.statusQuery.timer);
      this.statusQuery.reject(Error(reason));
      this.statusQuery = undefined;
    }
    this.log(`ERROR · ${reason}. Un ciclo físico podría continuar sin USB.`);
    this.changed();
  }
  private receive(line: string) {
    this.log(`RX · ${line}`);
    const message = parseDashboardLine(line);
    if (message.type === "magnetEstimate" && this.pending?.terminal === "DRY")
      this.firmwareMagnetEstimateMs = message.milliseconds;
    if (
      message.type === "event" &&
      [
        "DRY_INICIADO",
        "PICK_INICIADO",
        "ALTURA_SEGURA",
        "IR_A_RECOGIDA",
        "BAJAR_PARA_RECOGER",
        "RECOGIDA",
        "LEVANTAR_PIEZA",
        "TRANSPORTAR_PIEZA",
        "BAJAR_PARA_ENTREGAR",
        "LIBERAR_PIEZA",
        "RETIRAR_ELECTROIMAN",
      ].includes(message.name)
    )
      this.automaticPhase = message.name;
    if (message.type === "event" && message.name === "IMAN_TIMEOUT") {
      this.mayBeMagnetOn = false;
      this.magnetTimedOut = true;
    }
    if (message.type === "event" && message.name === "STOP") {
      this.stopEvent = true;
      this.stopInvalidated = false;
    }
    if (
      message.type === "error" &&
      message.name === "REFERENCIAS_INVALIDADAS" &&
      this.stopEvent
    )
      this.stopInvalidated = true;
    if (this.stopEvent && this.stopInvalidated) {
      this.mayBeMagnetOn = false;
      this.hardwareBusy = false;
      if (this.stopState !== "ninguna") this.stopState = "confirmada";
      this.changed();
    }
    if (this.failed) return;
    if (message.type === "banner" && message.name === "MATHBOT READY") {
      if (this.ready || this.pending) {
        this.fail("Reinicio detectado; reconecta para consultar");
        return;
      }
      this.ready = true;
      this.invalidate();
      this.banner.clear();
    } else if (message.type === "banner" && this.ready) {
      this.banner.add(message.name);
      this.identified = [
        "VERSION 3.0",
        "UNITS MM",
        "MAX X=237 Y=295 Z=48",
      ].every((part) => this.banner.has(part));
      if (this.identified) this.identifiedOnce = true;
    }
    if (
      this.pending?.query === "OFF" &&
      ((message.type === "event" && message.name === "STOP") ||
        (message.type === "error" &&
          message.name === "REFERENCIAS_INVALIDADAS"))
    ) {
      this.invalidate();
      this.changed();
      return;
    }
    if (
      (message.type === "event" &&
        (message.name === "STOP" || message.name === "IMAN_TIMEOUT")) ||
      (message.type === "error" && !this.pending)
    ) {
      this.fail(`Evento del controlador: ${line}`);
      return;
    }
    const concurrent = this.statusQuery;
    if (concurrent && (concurrent.started || message.type === "status")) {
      if (!concurrent.started && this.pending?.terminal)
        this.pending.snapshot.position = undefined;
      concurrent.started = true;
      const s = concurrent.snapshot;
      const expected = !s.status
        ? "status"
        : !s.position
          ? "position"
          : !s.limits
            ? "limit"
            : !s.sensor
              ? "sensor"
              : "ok";
      if (
        message.type !== expected ||
        (message.type === "ok" && message.name !== "STATUS")
      ) {
        this.fail("Respuesta STATUS concurrente incompleta o fuera de orden");
        return;
      }
      if (message.type === "status") s.status = message;
      if (message.type === "position") s.position = message;
      if (message.type === "limit") s.limits = message;
      if (message.type === "sensor") s.sensor = message;
      if (message.type === "ok") {
        this.status = s.status;
        this.position = s.position;
        this.limits = s.limits;
        this.sensor = s.sensor;
        this.updatedAt = concurrent.startedAt;
        this.mayBeMagnetOn = !!s.status?.magnet;
        this.hardwareBusy =
          !!this.pending?.terminal ||
          !!s.status?.moving ||
          !!s.status?.automatic;
        clearTimeout(concurrent.timer);
        this.statusQuery = undefined;
        concurrent.resolve();
      }
      this.changed();
      return;
    }
    const pending = this.pending;
    if (pending) {
      if (message.type === "error") {
        this.fail(`ERR ${message.name}`);
        return;
      }
      if (
        pending.terminal &&
        message.type !== "position" &&
        !(message.type === "ok" && message.name === pending.terminal)
      )
        pending.snapshot.position = undefined;
      if (pending.query === "STATUS") {
        const s = pending.snapshot;
        const expected = !s.status
          ? "status"
          : !s.position
            ? "position"
            : !s.limits
              ? "limit"
              : !s.sensor
                ? "sensor"
                : "ok";
        if (
          message.type !== expected ||
          (message.type === "ok" && message.name !== "STATUS")
        ) {
          this.fail("Respuesta STATUS incompleta o fuera de orden");
          return;
        }
      }
      if (pending.query === "STATUS" || pending.terminal) {
        if (message.type === "status") pending.snapshot.status = message;
        if (message.type === "position") pending.snapshot.position = message;
        if (message.type === "limit") pending.snapshot.limits = message;
        if (message.type === "sensor") pending.snapshot.sensor = message;
      }
      const done =
        (pending.query === "PING" &&
          message.type === "banner" &&
          message.name === "PONG") ||
        (pending.query === "ARM" &&
          message.type === "ok" &&
          message.name === "ARM") ||
        (pending.terminal !== undefined &&
          (["UNREF", "M3", "M5", "OFF"].includes(pending.terminal) ||
            !!pending.snapshot.position) &&
          message.type === "ok" &&
          message.name === pending.terminal) ||
        (pending.query === "STATUS" &&
          !!pending.snapshot.status &&
          !!pending.snapshot.position &&
          !!pending.snapshot.limits &&
          !!pending.snapshot.sensor &&
          message.type === "ok" &&
          message.name === "STATUS") ||
        (pending.query === "POS" && message.type === "position") ||
        (pending.query === "M119" && message.type === "limit") ||
        (pending.query === "S" && message.type === "sensor");
      if (done) {
        if (pending.query === "STATUS") {
          this.status = pending.snapshot.status;
          this.position = pending.snapshot.position;
          this.limits = pending.snapshot.limits;
          this.sensor = pending.snapshot.sensor;
          this.updatedAt = pending.startedAt;
          this.mayBeMagnetOn = !!this.status?.magnet;
          this.hardwareBusy = !!this.status?.moving || !!this.status?.automatic;
        }
        if (pending.query === "POS" && message.type === "position")
          this.position = message;
        if (pending.query === "M119" && message.type === "limit")
          this.limits = message;
        if (pending.query === "S" && message.type === "sensor")
          this.sensor = message;
        if (pending.query === "ARM") {
          this.status = undefined;
          this.updatedAt = undefined;
        }
        if (pending.query === "M5") this.mayBeMagnetOn = false;
        if (["MOVE", "HOME", "DRY"].includes(pending.terminal ?? ""))
          this.hardwareBusy = false;
        if (pending.terminal === "DRY") this.automaticPhase = "DRY_COMPLETADO";
        if (pending.terminal) {
          if (pending.snapshot.position)
            this.position = pending.snapshot.position;
          this.status = undefined;
          this.updatedAt = undefined;
        }
        clearTimeout(pending.timer);
        this.pending = undefined;
        pending.resolve();
      }
    }
    this.changed();
  }
  async query(query: Query) {
    if (this.failed || this.statusQuery)
      throw Error("Sesión inválida u ocupada");
    if (!["PING", "STATUS", "POS", "M119", "S"].includes(query))
      throw Error("Consulta no permitida");
    if (this.pending) {
      if (query !== "STATUS" || !this.canQueryStatusDuringAction)
        throw Error("Sesión inválida u ocupada");
      return new Promise<void>((resolve, reject) => {
        const timer = setTimeout(
          () => this.fail("Tiempo de STATUS concurrente agotado"),
          3000,
        );
        this.statusQuery = {
          snapshot: {},
          started: false,
          startedAt: Date.now(),
          resolve,
          reject,
          timer,
        };
        this.log("TX · STATUS");
        this.transport
          .write("STATUS")
          .catch(() => this.fail("Error de transmisión"));
      });
    }
    if (this.programRunning) throw Error("Programa en curso");
    return this.send(query, 3000);
  }
  private send(query: string, timeout: number, terminal?: string) {
    if (this.failed || this.pending || this.statusQuery)
      throw Error("Sesión inválida u ocupada");
    return new Promise<void>((resolve, reject) => {
      if (["MOVE", "HOME", "DRY"].includes(terminal ?? ""))
        this.hardwareBusy = true;
      const timer = setTimeout(
        () => this.fail("Tiempo de respuesta agotado"),
        timeout,
      );
      this.pending = {
        query,
        terminal,
        snapshot: {},
        startedAt: Date.now(),
        resolve,
        reject,
        timer,
      };
      this.log(`TX · ${query}`);
      this.transport
        .write(query)
        .catch(() => this.fail("Error de transmisión"));
    });
  }
  async arm(confirmed: boolean) {
    if (
      this.failed ||
      this.pending ||
      !confirmed ||
      !this.identified ||
      !this.updatedAt ||
      Date.now() - this.updatedAt >= 5000 ||
      !this.status ||
      !this.limits ||
      this.status.moving ||
      this.status.automatic ||
      this.status.magnet ||
      this.limits.x ||
      this.limits.y
    )
      throw Error(
        "Se requiere identidad, STATUS reciente, límites libres y confirmación del operador",
      );
    await this.send("ARM", 3000);
    this.authorized = true;
  }
  revokeAuthorization() {
    this.authorized = false;
  }
  async moveRelative(axis: "x" | "y" | "z", delta: number) {
    if (
      this.failed ||
      this.pending ||
      !this.authorized ||
      !this.identified ||
      !this.updatedAt ||
      Date.now() - this.updatedAt >= 5000 ||
      !this.status?.armed ||
      this.status.moving ||
      this.status.automatic ||
      !this.limits ||
      this.limits.x ||
      this.limits.y ||
      !this.position ||
      this.position[axis] === null
    )
      throw Error(
        "Se requiere autorización y STATUS reciente con eje referenciado y límites libres",
      );
    const amount = Number(Math.abs(delta).toFixed(3));
    const destination = this.position[axis]! + Math.sign(delta) * amount;
    if (
      !Number.isFinite(delta) ||
      amount === 0 ||
      amount > dashboardProfile.limits[axis] ||
      destination < 0.001 ||
      destination > dashboardProfile.limits[axis] - 0.001
    )
      throw Error("Destino o distancia inválidos");
    if (this.status.magnet)
      this.checkMagnetBudget(
        Math.ceil(amount * dashboardProfile.pulsesPerMm[axis] + 1) * 4 + 500,
      );
    const command = `${axis.toUpperCase()}${delta > 0 ? "+" : "-"}${amount}`;
    await this.send(
      command,
      Math.ceil(amount * dashboardProfile.pulsesPerMm[axis] * 3 + 30000),
      "MOVE",
    );
  }
  async moveAbsolute(target: Vec) {
    if (
      this.failed ||
      this.pending ||
      !this.authorized ||
      !this.identified ||
      !this.updatedAt ||
      Date.now() - this.updatedAt >= 5000 ||
      !this.status?.armed ||
      this.status.moving ||
      this.status.automatic ||
      !this.limits ||
      this.limits.x ||
      this.limits.y ||
      !this.position ||
      [this.position.x, this.position.y, this.position.z].some(
        (v) => v === null,
      )
    )
      throw Error("Se requieren autorización, referencias y STATUS reciente");
    const start = {
      x: this.position.x!,
      y: this.position.y!,
      z: this.position.z!,
    };
    if (![target.x, target.y, target.z].every(Number.isFinite))
      throw Error("Destino inválido");
    const xy = target.x !== start.x || target.y !== start.y;
    const z = target.z !== start.z;
    if (xy && z) throw Error("Mueve Z por separado de XY");
    const commands = planDashboardProgram(
      xy ? `G1 X${target.x} Y${target.y}` : `G1 Z${target.z}`,
      start,
    );
    if (commands.length !== 1) throw Error("El destino no produce movimiento");
    if (this.status.magnet)
      this.checkMagnetBudget(estimateMagnetMove(start, target) + 4);
    const pulses = Math.max(
      ...(["x", "y", "z"] as const).map(
        (axis) =>
          (Math.abs(target[axis] - start[axis]) + 0.001) *
          dashboardProfile.pulsesPerMm[axis],
      ),
    );
    await this.send(commands[0], Math.ceil(pulses * 3 + 30000), "MOVE");
  }
  async executeProgram(
    source: string,
    confirmed: boolean,
    progress: (completed: number, total: number) => void,
    transform?: DashboardTransform,
  ) {
    if (
      !confirmed ||
      this.programRunning ||
      this.failed ||
      this.pending ||
      !this.authorized ||
      !this.identified ||
      !this.updatedAt ||
      Date.now() - this.updatedAt >= 5000 ||
      !this.status?.armed ||
      this.status.magnet ||
      this.status.moving ||
      this.status.automatic ||
      !this.limits ||
      this.limits.x ||
      this.limits.y ||
      !this.position ||
      [this.position.x, this.position.y, this.position.z].some(
        (v) => v === null,
      )
    )
      throw Error(
        "Programa requiere confirmación y STATUS reciente con referencias, imán apagado y límites libres",
      );
    const start = {
      x: this.position.x!,
      y: this.position.y!,
      z: this.position.z!,
    };
    const commands = planDashboardProgram(source, start, transform);
    if (!commands.length) throw Error("El programa no contiene movimientos");
    this.programRunning = true;
    try {
      for (let i = 0; i < commands.length; i++) {
        if (
          this.failed ||
          !this.authorized ||
          !this.status?.armed ||
          this.status.moving ||
          this.status.automatic ||
          this.status.magnet ||
          !this.updatedAt ||
          Date.now() - this.updatedAt >= 5000 ||
          !this.limits ||
          this.limits.x ||
          this.limits.y ||
          !this.position ||
          [this.position.x, this.position.y, this.position.z].some(
            (v) => v === null,
          )
        )
          throw Error("Programa interrumpido; estado o posición desconocidos");
        const before = {
          x: this.position.x!,
          y: this.position.y!,
          z: this.position.z!,
        };
        const target = {
          x: this.position.x!,
          y: this.position.y!,
          z: this.position.z!,
        };
        for (const word of commands[i].split(" ").slice(1))
          target[word[0].toLowerCase() as keyof Vec] = Number(word.slice(1));
        const maxPulses = Math.max(
          ...(["x", "y", "z"] as const).map(
            (axis) =>
              (Math.abs(target[axis] - before[axis]) + 0.001) *
              dashboardProfile.pulsesPerMm[axis],
          ),
        );
        await this.send(commands[i], Math.ceil(maxPulses * 3 + 30000), "MOVE");
        await this.send("STATUS", 3000);
        if (
          !this.position ||
          (["x", "y", "z"] as const).some(
            (axis) =>
              this.position![axis] === null ||
              Math.abs(this.position![axis]! - target[axis]) > 0.001,
          )
        ) {
          this.fail("Posición reportada no coincide con el destino");
          throw Error("Programa interrumpido por posición inesperada");
        }
        progress(i + 1, commands.length);
      }
    } finally {
      this.programRunning = false;
      this.changed();
    }
  }
  private checkMagnetBudget(estimateMs: number) {
    if (
      !this.status ||
      !this.updatedAt ||
      estimateMs + 1000 >=
        this.status.remainingMs - (Date.now() - this.updatedAt)
    )
      throw Error("Tiempo restante del imán insuficiente o desconocido");
  }
  async jogUnreferenced(
    axis: "x" | "y" | "z",
    delta: number,
    confirmed: boolean,
  ) {
    if (
      !confirmed ||
      this.failed ||
      this.pending ||
      !this.authorized ||
      !this.identified ||
      !this.updatedAt ||
      Date.now() - this.updatedAt >= 5000 ||
      !this.status?.armed ||
      this.status.moving ||
      this.status.automatic ||
      this.status.magnet ||
      !this.limits ||
      this.limits.x ||
      this.limits.y ||
      !this.position ||
      this.position[axis] !== null
    )
      throw Error(
        "Ajuste requiere eje sin referencia, autorización y STATUS reciente",
      );
    const amount = Number(Math.abs(delta).toFixed(3));
    if (
      !Number.isFinite(delta) ||
      amount === 0 ||
      amount > (axis === "z" ? 5 : 50)
    )
      throw Error("Ajuste fuera del límite permitido");
    await this.send(
      `J${axis.toUpperCase()}${delta > 0 ? "+" : "-"}${amount}`,
      Math.ceil(amount * dashboardProfile.pulsesPerMm[axis] * 3 + 30000),
      "MOVE",
    );
  }
  async reference(
    command: "HX-" | "HY-" | "HY+" | "REFZ" | "ZERO" | "UNREF",
    confirmed: boolean,
  ) {
    if (
      !["HX-", "HY-", "HY+", "REFZ", "ZERO", "UNREF"].includes(command) ||
      !confirmed ||
      this.failed ||
      this.pending ||
      !this.authorized ||
      !this.identified ||
      !this.updatedAt ||
      Date.now() - this.updatedAt >= 5000 ||
      !this.status?.armed ||
      this.status.moving ||
      this.status.automatic ||
      this.status.magnet ||
      !this.limits ||
      this.limits.x ||
      this.limits.y
    )
      throw Error(
        "Se requiere autorización, confirmación y STATUS reciente con límites libres e imán apagado",
      );
    await this.send(
      command,
      command.startsWith("H") ? 30000 : 3000,
      command.startsWith("H") ? "HOME" : command,
    );
  }
  async dry(a: Vec, b: Vec, safeZ: number, confirmed: boolean) {
    if (
      !confirmed ||
      this.failed ||
      this.pending ||
      !this.authorized ||
      !this.identified ||
      !this.updatedAt ||
      Date.now() - this.updatedAt >= 5000 ||
      !this.status?.armed ||
      this.status.moving ||
      this.status.automatic ||
      this.status.magnet ||
      !this.limits ||
      this.limits.x ||
      this.limits.y ||
      !this.position ||
      [this.position.x, this.position.y, this.position.z].some(
        (v) => v === null,
      )
    )
      throw Error("DRY requiere confirmación, referencias y STATUS reciente");
    const values = [a.x, a.y, a.z, b.x, b.y, b.z, safeZ].map((v) =>
      Number(v.toFixed(3)),
    );
    const actualA = { x: values[0], y: values[1], z: values[2] },
      actualB = { x: values[3], y: values[4], z: values[5] };
    if (
      estimateTransport(actualA, actualB, values[6]) >=
      dashboardProfile.magnetLimitMs
    )
      throw Error("Transporte demasiado largo");
    const command = `DRY ${values.join(" ")}`;
    this.firmwareMagnetEstimateMs = undefined;
    // Upper bound for nine legs at the slow homing edge interval, plus overhead.
    const timeout = 9 * 96000 * 3 + 60000;
    await this.send(command, timeout, "DRY");
  }
  async magnetOn(confirmed: boolean) {
    if (
      !confirmed ||
      this.failed ||
      this.pending ||
      !this.authorized ||
      !this.identified ||
      !this.updatedAt ||
      Date.now() - this.updatedAt >= 5000 ||
      !this.status?.armed ||
      this.status.moving ||
      this.status.automatic ||
      this.status.magnet ||
      !this.limits ||
      this.limits.x ||
      this.limits.y
    )
      throw Error(
        "M3 requiere autorización, confirmación y STATUS reciente con límites libres",
      );
    this.mayBeMagnetOn = true;
    await this.send("M3", 3000, "M3");
    await this.query("STATUS");
  }
  async magnetOff() {
    if (this.failed || this.pending || !this.identified)
      throw Error("Sesión no disponible");
    await this.send("M5", 3000, "M5");
  }
  async off(securedZ: boolean) {
    if (!securedZ || this.failed || this.pending || !this.identified)
      throw Error("Confirma que Z está asegurado y la sesión está disponible");
    await this.send("OFF", 3000, "OFF");
    this.invalidate();
  }
  async emergency() {
    if (!this.identifiedOnce)
      throw Error("Controlador no identificado; usa la parada física");
    this.stopState = "solicitada";
    this.stopEvent = false;
    this.stopInvalidated = false;
    this.fail("Parada solicitada; estado y referencias desconocidos");
    this.log("TX · !");
    await this.transport.write("!");
    this.stopState =
      this.stopEvent && this.stopInvalidated ? "confirmada" : "transmitida";
    this.changed();
  }
  async close() {
    this.failed = true;
    if (this.pending) {
      clearTimeout(this.pending.timer);
      this.pending.reject(Error("Sesión cerrada"));
      this.pending = undefined;
    }
    if (this.statusQuery) {
      clearTimeout(this.statusQuery.timer);
      this.statusQuery.reject(Error("Sesión cerrada"));
      this.statusQuery = undefined;
    }
    this.invalidate();
    await this.transport.close();
  }
}
