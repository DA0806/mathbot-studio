import { distance, type Vec } from "./motion";

export type Measurement = { target: Vec; measured: Vec; timeMs: number };
export function parseMeasurementCsv(source: string): Measurement[] {
  const lines = source
    .trim()
    .replace(/^\uFEFF/, "")
    .split(/\r?\n/);
  if (
    lines.shift()?.trim() !==
    "time_ms,target_x,target_y,target_z,measured_x,measured_y,measured_z"
  )
    throw Error("Encabezado CSV inválido");
  return lines.map((line, i) => {
    const cells = line.split(",").map((cell) => cell.trim());
    if (
      cells.length !== 7 ||
      cells.some((cell) => !cell || !Number.isFinite(Number(cell)))
    )
      throw Error(`Línea ${i + 2}: medición inválida`);
    const [timeMs, x, y, z, mx, my, mz] = cells.map(Number);
    return { timeMs, target: { x, y, z }, measured: { x: mx, y: my, z: mz } };
  });
}
export function analyzeMeasurements(rows: Measurement[]) {
  if (
    !rows.length ||
    rows.some(
      (row, i) =>
        ![
          ...Object.values(row.target),
          ...Object.values(row.measured),
          row.timeMs,
        ].every(Number.isFinite) ||
        (i > 0 && row.timeMs < rows[i - 1].timeMs),
    )
  )
    throw Error("Mediciones inválidas o tiempos fuera de orden");
  const samples = rows.map((row) => ({
    ...row,
    absoluteError: {
      x: Math.abs(row.target.x - row.measured.x),
      y: Math.abs(row.target.y - row.measured.y),
      z: Math.abs(row.target.z - row.measured.z),
    },
    spatialError: distance(row.target, row.measured),
  }));
  return {
    samples,
    rmse: Math.sqrt(
      samples.reduce((sum, sample) => sum + sample.spatialError ** 2, 0) /
        samples.length,
    ),
    maxError: samples.reduce(
      (max, sample) => Math.max(max, sample.spatialError),
      0,
    ),
    measuredLength: rows
      .slice(1)
      .reduce(
        (sum, row, i) => sum + distance(rows[i].measured, row.measured),
        0,
      ),
    durationMs: rows.at(-1)!.timeMs - rows[0].timeMs,
  };
}
