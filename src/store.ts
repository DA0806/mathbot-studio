import { create } from "zustand";
import { persist } from "zustand/middleware";
import { referenceLimits, validatePoint, zero, type Vec } from "./core/motion";
import { parseGcode, type Program } from "./core/gcode";
type Log = { time: string; text: string };
type State = {
  limits: Vec;
  maxFeed: number;
  feed: number;
  step: number;
  baud: number;
  position: Vec;
  origin: Vec;
  toolOffset: Vec;
  referenced: boolean;
  status: "idle" | "running" | "paused" | "error";
  mode: "simulation" | "diagnostic";
  program: Program | null;
  progress: number;
  magnet: boolean;
  sensor: boolean;
  logs: Log[];
  operation: number;
  set: (v: Partial<State>) => void;
  log: (s: string) => void;
  home: (axis?: keyof Vec) => void;
  jog: (axis: keyof Vec, delta: number) => void;
  moveTo: (point: Vec) => void;
  load: (text: string) => void;
  run: () => Promise<void>;
  physics: () => Promise<void>;
  stop: () => void;
  recover: () => void;
};
export const useMachine = create<State>()(
  persist(
    (set, get) => ({
      limits: referenceLimits,
      maxFeed: 2000,
      feed: 600,
      step: 5,
      baud: 115200,
      position: zero(),
      origin: zero(),
      toolOffset: zero(),
      referenced: false,
      status: "idle",
      mode: "simulation",
      program: null,
      progress: 0,
      magnet: false,
      sensor: false,
      logs: [],
      operation: 0,
      set: (v) => set(v),
      log: (text) =>
        set((s) => ({
          logs: [
            ...s.logs.slice(-199),
            { time: new Date().toLocaleTimeString(), text },
          ],
        })),
      home: (axis) => {
        const s = get();
        if (s.mode !== "simulation" || s.status !== "idle") return;
        const p = axis ? { ...s.position, [axis]: 0 } : zero();
        set({
          position: p,
          referenced: axis ? s.referenced : true,
          origin: axis ? s.origin : zero(),
        });
        get().log("SIM · Referencia " + (axis?.toUpperCase() ?? "XYZ"));
      },
      jog: (axis, delta) => {
        const s = get();
        try {
          if (s.mode !== "simulation" || s.status !== "idle" || !s.referenced)
            throw Error("Primero referencia la máquina simulada");
          const p = { ...s.position, [axis]: s.position[axis] + delta };
          validatePoint(p, s.limits, s.feed, s.maxFeed);
          set({ position: p });
          get().log(`SIM · ${axis.toUpperCase()} → ${p[axis].toFixed(2)} mm`);
        } catch (e) {
          get().log("AVISO · " + (e as Error).message);
        }
      },
      moveTo: (point) => {
        const s = get();
        try {
          if (s.mode !== "simulation" || s.status !== "idle" || !s.referenced)
            throw Error(
              "Movimiento absoluto requiere referencia y simulación libre",
            );
          validatePoint(point, s.limits, s.feed, s.maxFeed);
          set({ position: { ...point } });
          get().log("SIM · Movimiento absoluto de máquina");
        } catch (e) {
          get().log("AVISO · " + (e as Error).message);
        }
      },
      load: (text) => {
        try {
          const s = get();
          if (s.status !== "idle" || s.mode !== "simulation")
            throw Error("Operación ocupada o modo diagnóstico");
          const program = parseGcode(text, s.position, s.limits, s.maxFeed);
          set({ program, progress: 0 });
          get().log(`Programa validado · ${program.segments.length} segmentos`);
        } catch (e) {
          if (get().status === "idle") set({ program: null, progress: 0 });
          get().log("ERROR · " + (e as Error).message);
        }
      },
      run: async () => {
        const s = get();
        if (
          s.mode !== "simulation" ||
          s.status !== "idle" ||
          !s.referenced ||
          !s.program
        ) {
          get().log("AVISO · Se requiere referencia y programa válido");
          return;
        }
        let program: Program;
        try {
          program = parseGcode(
            s.program.source,
            s.position,
            s.limits,
            s.maxFeed,
          );
        } catch (e) {
          get().log("ERROR · " + (e as Error).message);
          return;
        }
        const token = s.operation + 1;
        set({ status: "running", operation: token, progress: 0, program });
        for (let i = 0; i < program.segments.length; i++) {
          while (get().status === "paused" && get().operation === token)
            await new Promise((r) => setTimeout(r, 80));
          if (get().operation !== token || get().status !== "running") return;
          await new Promise((r) => setTimeout(r, 8));
          if (get().operation !== token) return;
          set({
            position: program.segments[i].to,
            progress: (i + 1) / program.segments.length,
          });
        }
        set({ status: "idle" });
        get().log("SIM · Programa completado");
      },
      physics: async () => {
        const s = get();
        if (s.mode !== "simulation" || s.status !== "idle" || !s.referenced) {
          get().log("ERROR · Física requiere simulación y referencia");
          return;
        }
        const points: Vec[] = [
          { x: 100, y: 100, z: 30 },
          { x: 100, y: 100, z: 10 },
          { x: 100, y: 100, z: 10 },
          { x: 100, y: 100, z: 10 },
          { x: 100, y: 100, z: 30 },
          { x: 200, y: 200, z: 30 },
          { x: 200, y: 200, z: 10 },
          { x: 200, y: 200, z: 10 },
          { x: 200, y: 200, z: 30 },
        ];
        try {
          points.forEach((p) => validatePoint(p, s.limits, s.feed, s.maxFeed));
        } catch (e) {
          get().log("ERROR · " + (e as Error).message);
          return;
        }
        const token = s.operation + 1,
          start = Date.now();
        set({ status: "running", operation: token });
        const names = [
          "Ir a detección",
          "Aproximación",
          "Validar sensor",
          "Activar electroimán",
          "Elevar",
          "Trasladar",
          "Descender",
          "Liberar",
          "Regresar a altura segura",
        ];
        for (let i = 0; i < 9; i++) {
          if (get().operation !== token) return;
          if (Date.now() - start > 30000) {
            get().stop();
            get().log("ERROR · Tiempo máximo de secuencia");
            return;
          }
          get().log(`SIM · ${i + 1}/9 ${names[i]}`);
          await new Promise((r) => setTimeout(r, 250));
          if (get().operation !== token) return;
          if (i === 2 && !get().sensor) {
            get().stop();
            get().log(
              "ERROR · Sensor no detecta metal; liberación no verificada",
            );
            return;
          }
          if (i === 3) set({ magnet: true });
          if (i === 7) set({ magnet: false });
          set({ position: points[i] });
        }
        set({ status: "idle" });
        get().log("SIM · Secuencia finalizada; liberación virtual");
      },
      stop: () => {
        set((s) => ({
          status: "error",
          operation: s.operation + 1,
          referenced: false,
          program: null,
          progress: 0,
        }));
        get().log(
          "PARADA · Recuperación y referencia necesarias. Estado de carga desconocido.",
        );
      },
      recover: () => {
        if (get().mode !== "simulation") return;
        set({ status: "idle" });
        get().log(
          "SIM · Recuperado; inspecciona la carga virtual y vuelve a referenciar",
        );
      },
    }),
    {
      name: "mathbot-preferences",
      partialize: (s) => ({
        limits: s.limits,
        maxFeed: s.maxFeed,
        feed: s.feed,
        step: s.step,
        baud: s.baud,
        toolOffset: s.toolOffset,
      }),
    },
  ),
);
