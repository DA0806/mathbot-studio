import { expect, it } from "vitest";
import { measuredPulsesPerMm } from "../src/core/dashboard-calibration";

it("calcula propuesta desde pulsos y distancia medida, sin aceptar divisiones inválidas", () => {
  expect(measuredPulsesPerMm(2000, 10)).toBe(200);
  expect(() => measuredPulsesPerMm(100, 0)).toThrow();
  expect(() => measuredPulsesPerMm(-1, 10)).toThrow();
});
