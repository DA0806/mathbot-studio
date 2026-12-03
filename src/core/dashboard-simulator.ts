import type { Transport } from "./serial";
import { dashboardProfile, estimateTransport, pulses } from "./dashboard-v3";
import type { Vec } from "./motion";

/** Explicit virtual transport; actions use a short simulated delay, not real timing. */
export class DashboardSimulator implements Transport {
  private onLine: (line: string) => void = () => {};
  private opened = false;
  private armed = false;
  private magnetAt: number | null = null;
  private moving = false;
  private automatic = false;
  private timer?: ReturnType<typeof setTimeout>;
  private position: Vec = { x: 0, y: 0, z: 0 };
  private referenced = { x: false, y: false, z: false };
  constructor(private now = () => Date.now()) {}
  async open(baud: number) {
    if (baud !== 115200) throw Error("Baudios inválidos");
    this.opened = true;
  }
  read(onLine: (line: string) => void) {
    this.onLine = onLine;
    queueMicrotask(() => {
      if (this.opened)
        [
          "MATHBOT READY",
          "VERSION 3.0",
          "UNITS MM",
          "MAX X=237 Y=295 Z=48",
          this.pos(),
          "LIMIT X=0 Y=0",
        ].forEach(onLine);
    });
  }
  async close() {
    this.opened = false;
    if (this.timer) clearTimeout(this.timer);
    this.moving = false;
    this.automatic = false;
  }
  private emit(line: string) {
    this.onLine(line);
  }
  private pos() {
    return `POS ${(["x", "y", "z"] as const).map((k) => `${k.toUpperCase()}=${this.referenced[k] ? this.position[k].toFixed(3) : "NA"}`).join(" ")}`;
  }
  private stop() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = undefined;
    this.moving = false;
    this.automatic = false;
    this.armed = false;
    this.magnetAt = null;
    this.referenced = { x: false, y: false, z: false };
    this.emit("EVENT STOP");
    this.emit("ERR REFERENCIAS_INVALIDADAS");
  }
  private schedule(finish: () => void) {
    this.moving = true;
    this.timer = setTimeout(() => {
      this.timer = undefined;
      this.moving = false;
      if (this.opened) finish();
    }, 25);
  }
  async write(input: string) {
    if (!this.opened) throw Error("Simulador cerrado");
    const command = input.trim().toUpperCase();
    if (this.magnetAt !== null && this.now() - this.magnetAt >= 30000) {
      if (this.moving || this.automatic) {
        this.stop();
        this.emit("ERR TIEMPO_IMAN_AGOTADO");
      } else {
        this.magnetAt = null;
        this.emit("EVENT IMAN_TIMEOUT");
      }
    }
    const remaining =
      this.magnetAt === null
        ? 0
        : Math.max(0, 30000 - (this.now() - this.magnetAt));
    if (command === "!" || command === "STOP") {
      this.stop();
      return;
    }
    if (command === "OFF") {
      this.stop();
      this.emit("OK OFF");
      return;
    }
    if (command === "PING") {
      this.emit("PONG");
      return;
    }
    if (command === "POS") {
      this.emit(this.pos());
      return;
    }
    if (command === "M119") {
      this.emit("LIMIT X=0 Y=0");
      return;
    }
    if (command === "S") {
      this.emit("SENSOR METAL=0");
      return;
    }
    if (command === "STATUS") {
      this.emit(
        `STATUS ARM=${+this.armed} MOV=${+this.moving} IMAN=${+(this.magnetAt !== null)} AUTO=${+this.automatic} RESTANTE_MS=${remaining}`,
      );
      this.emit(this.pos());
      this.emit("LIMIT X=0 Y=0");
      this.emit("SENSOR METAL=0");
      this.emit("OK STATUS");
      return;
    }
    if (command === "M5") {
      if (this.automatic || (this.magnetAt !== null && this.moving))
        this.stop();
      else this.magnetAt = null;
      this.emit("OK M5");
      return;
    }
    if (this.moving || this.automatic) {
      this.emit("ERR BUSY");
      return;
    }
    if (command === "ARM") {
      this.armed = true;
      this.emit("OK ARM");
      return;
    }
    if (!this.armed) {
      this.emit("ERR BLOQUEADO");
      return;
    }
    if (command === "M3") {
      if (this.magnetAt !== null) {
        this.emit("ERR IMAN_BLOQUEADO");
        return;
      }
      this.magnetAt = this.now();
      this.emit("OK M3");
      return;
    }
    if (["ZERO", "REFZ", "UNREF"].includes(command)) {
      if (this.magnetAt !== null) return;
      if (command === "ZERO") {
        this.position = { x: 0, y: 0, z: 0 };
        this.referenced = { x: true, y: true, z: true };
      }
      if (command === "REFZ") {
        this.position.z = 0;
        this.referenced.z = true;
      }
      if (command === "UNREF")
        this.referenced = { x: false, y: false, z: false };
      else this.emit(this.pos());
      this.emit(`OK ${command}`);
      return;
    }
    if (["HX-", "HY-", "HY+"].includes(command)) {
      if (this.magnetAt !== null) return;
      const axis = command[1].toLowerCase() as "x" | "y";
      this.emit("EVENT HOME_BUSCANDO");
      this.emit("EVENT MOVIMIENTO_INICIADO");
      this.referenced[axis] = false;
      this.schedule(() => {
        this.emit("EVENT MOVIMIENTO_INICIADO");
        this.position[axis] = command === "HY+" ? dashboardProfile.limits.y : 0;
        this.referenced[axis] = true;
        this.emit(this.pos());
        this.emit("OK HOME");
      });
      return;
    }
    const relative = command.match(/^(J?)([XYZ])([+-])(\d+(?:\.\d+)?)$/);
    if (relative) {
      const axis = relative[2].toLowerCase() as keyof Vec,
        amount = Number(relative[4]),
        adjust = relative[1] === "J";
      if (!amount || amount > dashboardProfile.limits[axis]) {
        this.emit("ERR DISTANCIA");
        return;
      }
      if (
        adjust &&
        (this.referenced[axis] ||
          this.magnetAt !== null ||
          amount > (axis === "z" ? 5 : 50))
      ) {
        this.emit("ERR AJUSTE_NO_PERMITIDO");
        return;
      }
      if (!adjust && !this.referenced[axis]) {
        this.emit("ERR SIN_REFERENCIA");
        return;
      }
      const deltaPulses = pulses(axis, amount);
      const next =
        this.position[axis] +
        (relative[3] === "+" ? deltaPulses : -deltaPulses) /
          dashboardProfile.pulsesPerMm[axis];
      if (!adjust && (next < 0 || next > dashboardProfile.limits[axis])) {
        this.emit("ERR FUERA_DEL_AREA");
        return;
      }
      if (
        this.magnetAt !== null &&
        (deltaPulses ? deltaPulses * 4 + 500 : 0) + 1000 >= remaining
      ) {
        this.emit("ERR TIEMPO_IMAN_INSUFICIENTE");
        return;
      }
      const finish = () => {
        this.position[axis] = next;
        this.emit(this.pos());
        this.emit("OK MOVE");
      };
      if (deltaPulses) {
        this.emit("EVENT MOVIMIENTO_INICIADO");
        this.schedule(finish);
      } else finish();
      return;
    }
    if (command.startsWith("G1 ")) {
      const tokens = command.slice(3).split(/ +/),
        next = { ...this.position },
        seen = new Set<string>();
      for (const token of tokens) {
        const m = token.match(/^([XYZ])([+-]?(?:\d+(?:\.\d*)?|\.\d+))$/);
        if (!m || seen.has(m[1])) {
          this.emit("ERR COORDENADA");
          return;
        }
        const axis = m[1].toLowerCase() as keyof Vec,
          value = Number(m[2]);
        seen.add(m[1]);
        if (value < 0 || value > dashboardProfile.limits[axis]) {
          this.emit("ERR FUERA_DEL_AREA");
          return;
        }
        if (!this.referenced[axis]) {
          this.emit("ERR SIN_REFERENCIA");
          return;
        }
        next[axis] = pulses(axis, value) / dashboardProfile.pulsesPerMm[axis];
      }
      if (!seen.size || (seen.has("Z") && (seen.has("X") || seen.has("Y")))) {
        this.emit("ERR MOVER_Z_POR_SEPARADO");
        return;
      }
      const maxDelta = Math.max(
        ...(["x", "y", "z"] as const).map((axis) =>
          Math.abs(
            pulses(axis, next[axis]) - pulses(axis, this.position[axis]),
          ),
        ),
      );
      const estimate = maxDelta ? maxDelta * 4 + 500 : 0;
      if (this.magnetAt !== null && estimate + 1000 >= remaining) {
        this.emit("ERR TIEMPO_IMAN_INSUFICIENTE");
        return;
      }
      const finish = () => {
        this.position = next;
        this.emit(this.pos());
        this.emit("OK MOVE");
      };
      if (estimate) {
        this.emit("EVENT MOVIMIENTO_INICIADO");
        this.schedule(finish);
      } else finish();
      return;
    }
    const auto = command.match(/^(DRY|PICK) (.+)$/);
    if (auto) {
      const n = auto[2].split(" ").map(Number);
      if (
        n.length !== 7 ||
        !Object.values(this.referenced).every(Boolean) ||
        this.magnetAt !== null
      ) {
        this.emit("ERR REVISAR_REFERENCIAS_IMAN");
        return;
      }
      const a = { x: n[0], y: n[1], z: n[2] },
        b = { x: n[3], y: n[4], z: n[5] };
      let estimate: number;
      try {
        estimate = estimateTransport(a, b, n[6]);
      } catch {
        this.emit("ERR ALTURA_SEGURA_INVALIDA");
        return;
      }
      this.emit(`ESTIMADO_IMAN_MS=${estimate}`);
      if (estimate >= 30000) {
        this.emit("ERR TRANSPORTE_DEMASIADO_LARGO");
        return;
      }
      this.emit(`EVENT ${auto[1]}_INICIADO`);
      this.automatic = true;
      this.schedule(() => {
        for (const phase of [
          "ALTURA_SEGURA",
          "IR_A_RECOGIDA",
          "BAJAR_PARA_RECOGER",
          "RECOGIDA",
          "LEVANTAR_PIEZA",
          "TRANSPORTAR_PIEZA",
          "BAJAR_PARA_ENTREGAR",
          "LIBERAR_PIEZA",
          "RETIRAR_ELECTROIMAN",
        ])
          this.emit(`EVENT ${phase}`);
        this.position = { ...b, z: n[6] };
        this.automatic = false;
        this.emit(this.pos());
        this.emit(`OK ${auto[1]}`);
      });
      return;
    }
    this.emit("ERR COMANDO_DESCONOCIDO");
  }
}
