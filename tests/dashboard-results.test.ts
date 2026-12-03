import { expect, it } from "vitest";
import {
  analyzeMeasurements,
  parseMeasurementCsv,
} from "../src/core/dashboard-results";

it("calcula errores solo desde pares medidos y longitud de trayectoria", () => {
  const result = analyzeMeasurements([
    { target: { x: 0, y: 0, z: 0 }, measured: { x: 0, y: 0, z: 0 }, timeMs: 0 },
    {
      target: { x: 1, y: 1, z: 0 },
      measured: { x: 2, y: 1, z: 0 },
      timeMs: 1000,
    },
  ]);
  expect(result.rmse).toBeCloseTo(Math.sqrt(0.5));
  expect(result.maxError).toBe(1);
  expect(result.measuredLength).toBeCloseTo(Math.sqrt(5));
  expect(result.durationMs).toBe(1000);
  expect(result.samples[1].absoluteError).toEqual({ x: 1, y: 0, z: 0 });
});

it("valida CSV de mediciones explícitas sin convertir celdas vacías en cero", () => {
  expect(
    parseMeasurementCsv(
      "time_ms,target_x,target_y,target_z,measured_x,measured_y,measured_z\n0,1,2,3,1,2,3",
    ),
  ).toHaveLength(1);
  expect(() =>
    parseMeasurementCsv(
      "time_ms,target_x,target_y,target_z,measured_x,measured_y,measured_z\n0,,2,3,1,2,3",
    ),
  ).toThrow();
});
