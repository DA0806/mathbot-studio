import { expect, it, vi } from "vitest";
import { DashboardSimulator } from "../src/core/dashboard-simulator";
import { DashboardDiagnostic } from "../src/core/dashboard-diagnostic";

it("simulador reproduce consultas, referencias y terminales sin hardware", async () => {
  const simulator = new DashboardSimulator();
  const lines: string[] = [];
  await simulator.open(115200);
  simulator.read(
    (line) => lines.push(line),
    () => {},
  );
  await simulator.write("STATUS");
  expect(lines).toContain("POS X=NA Y=NA Z=NA");
  await simulator.write("ARM");
  await simulator.write("ZERO");
  await simulator.write("X+1");
  expect(lines).toContain("OK ARM");
  expect(lines).toContain("OK ZERO");
  await vi.waitFor(() => expect(lines).toContain("OK MOVE"));
  await simulator.write("!");
  expect(lines).toContain("EVENT STOP");
  expect(lines).toContain("ERR REFERENCIAS_INVALIDADAS");
  await simulator.close();
});

it("simula G1 en eje referenciado aunque otro eje sin referencia tenga posición interna negativa", async () => {
  const sim = new DashboardSimulator();
  const lines: string[] = [];
  await sim.open(115200);
  sim.read(
    (line) => lines.push(line),
    () => {},
  );
  await sim.write("ARM");
  await sim.write("JX-1");
  await vi.waitFor(() => expect(lines).toContain("OK MOVE"));
  await sim.write("HY-");
  await vi.waitFor(() => expect(lines).toContain("OK HOME"));
  await sim.write("G1 Y1");
  await vi.waitFor(() => expect(lines.at(-1)).toBe("OK MOVE"));
  expect(lines).toContain("POS X=NA Y=1.000 Z=NA");
  await sim.close();
});

it("simula BUSY y permite detener un movimiento antes de su confirmación", async () => {
  const sim = new DashboardSimulator();
  const lines: string[] = [];
  await sim.open(115200);
  sim.read(
    (line) => lines.push(line),
    () => {},
  );
  await sim.write("ARM");
  await sim.write("ZERO");
  await sim.write("X+1");
  await sim.write("Y+1");
  expect(lines).toContain("ERR BUSY");
  await sim.write("STATUS");
  expect(lines).toContain("STATUS ARM=1 MOV=1 IMAN=0 AUTO=0 RESTANTE_MS=0");
  await sim.write("!");
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(lines).toContain("EVENT STOP");
  expect(lines).not.toContain("OK MOVE");
  await sim.close();
});

it("ejecuta programa validado con confirmación por segmento", async () => {
  const adapter = new DashboardDiagnostic(
    new DashboardSimulator(),
    () => {},
    () => {},
  );
  await adapter.open();
  await Promise.resolve();
  await adapter.query("STATUS");
  await adapter.arm(true);
  await adapter.query("STATUS");
  await adapter.reference("ZERO", true);
  await adapter.query("STATUS");
  const progress: number[] = [];
  const execution = adapter.executeProgram("G1 X1.002 Y1\nG1 Z1", true, (completed) =>
    progress.push(completed),
  );
  await expect(adapter.query("STATUS")).rejects.toThrow();
  await execution;
  expect(progress).toEqual([1, 2]);
  expect(adapter.position).toMatchObject({ x: 1, y: 1, z: 1 });
  await adapter.close();
});
