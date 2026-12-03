import { it, expect, vi } from "vitest";
import { MarlinDiagnostic } from "../src/core/marlin";
import type { Transport } from "../src/core/serial";
it("diagnostica Marlin genérico sin habilitar movimiento", async () => {
  const sent: string[] = [];
  let onLine: (s: string) => void = () => {};
  const fake: Transport = {
    open: async () => {},
    close: async () => {},
    read: (fn) => {
      onLine = fn;
    },
    write: async (command) => {
      sent.push(command);
      queueMicrotask(() => {
        if (command === "M115") onLine("FIRMWARE_NAME:Marlin 2");
        onLine("ok");
      });
    },
  };
  const adapter = new MarlinDiagnostic(fake, () => {}, () => {}, 0);
  expect(await adapter.open(115200)).toContain("Marlin");
  await adapter.position();
  await adapter.endstops();
  await adapter.close();
  expect(sent).toEqual(["M115", "M114", "M119"]);
  await expect(adapter.move({ x: 1, y: 0, z: 0 }, 100)).rejects.toThrow();
});
it("acepta start durante arranque y rechaza un reset posterior", async () => {
  vi.useFakeTimers();
  let onLine: (s: string) => void = () => {};
  const sent: string[] = [];
  const failure = vi.fn();
  const fake: Transport = {
    open: async () => {},
    close: async () => {},
    read: (fn) => { onLine = fn; },
    write: async command => {
      sent.push(command);
      queueMicrotask(() => { onLine("FIRMWARE_NAME:Marlin 2"); onLine("ok"); });
    },
  };
  const adapter = new MarlinDiagnostic(fake, () => {}, failure, 2000);
  const opened = adapter.open(115200);
  await Promise.resolve();
  onLine("start");
  expect(sent).toEqual([]);
  expect(failure).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(2000);
  await opened;
  expect(sent).toEqual(["M115"]);
  onLine("start");
  expect(failure).toHaveBeenCalledWith("Reinicio inesperado");
  await expect(adapter.position()).rejects.toThrow();
  await adapter.close();
  vi.useRealTimers();
});
