import { parseGcode } from "./gcode";
import { validatePoint, type Vec } from "./motion";
import { dashboardProfile, pulses } from "./dashboard-v3";

export type DashboardTransform = {
  scale: number;
  rotationDeg: number;
  offset: Vec;
  headOffset?: Vec;
  zDirection: 1 | -1;
};
export const identityTransform: DashboardTransform = {
  scale: 1,
  rotationDeg: 0,
  offset: { x: 0, y: 0, z: 0 },
  headOffset: { x: 0, y: 0, z: 0 },
  zDirection: 1,
};

/** Produces the exact pulse-quantized commands that are reviewed and sent. */
export function planDashboardProgram(
  source: string,
  start: Vec,
  transform: DashboardTransform = identityTransform,
): string[] {
  const { scale, rotationDeg, zDirection } = transform;
  const headOffset = transform.headOffset ?? { x: 0, y: 0, z: 0 };
  const offset = {
    x: transform.offset.x + headOffset.x,
    y: transform.offset.y + headOffset.y,
    z: transform.offset.z + headOffset.z,
  };
  if (
    ![
      scale,
      rotationDeg,
      ...Object.values(offset),
      ...Object.values(headOffset),
    ].every(Number.isFinite) ||
    scale <= 0 ||
    ![1, -1].includes(zDirection)
  )
    throw Error("Transformación inválida");
  validatePoint(start, dashboardProfile.limits, 1, 1);
  const angle = (rotationDeg * Math.PI) / 180,
    c = Math.cos(angle),
    s = Math.sin(angle);
  const dx = (start.x - offset.x) / scale,
    dy = (start.y - offset.y) / scale;
  const initial = {
    x: dx * c + dy * s,
    y: -dx * s + dy * c,
    z: (start.z - offset.z) / (scale * zDirection),
  };
  const shift = { x: 1_000_000, y: 1_000_000, z: 1_000_000 };
  const shifted = {
    x: initial.x + shift.x,
    y: initial.y + shift.y,
    z: initial.z + shift.z,
  };
  const program = parseGcode(
    source,
    shifted,
    { x: 2_000_000, y: 2_000_000, z: 2_000_000 },
    1_000_000,
    shift,
  );
  const quantize = (p: Vec): Vec => ({
    x: pulses("x", p.x) / 200,
    y: pulses("y", p.y) / 200,
    z: pulses("z", p.z) / 2000,
  });
  let current = quantize(start),
    previousIdeal = start;
  return program.segments.flatMap(({ to, line }) => {
    const x = to.x - shift.x,
      y = to.y - shift.y,
      z = to.z - shift.z;
    const raw = {
      x: scale * (x * c - y * s) + offset.x,
      y: scale * (x * s + y * c) + offset.y,
      z: scale * zDirection * z + offset.z,
    };
    const edge = (axis: keyof Vec) =>
      raw[axis] < 0 && raw[axis] >= -1e-9
        ? 0
        : raw[axis] > dashboardProfile.limits[axis] &&
            raw[axis] <= dashboardProfile.limits[axis] + 1e-9
          ? dashboardProfile.limits[axis]
          : raw[axis];
    const ideal = { x: edge("x"), y: edge("y"), z: edge("z") };
    validatePoint(ideal, dashboardProfile.limits, 1, 1);
    const xyChanged =
      Math.abs(previousIdeal.x - ideal.x) > 1e-8 ||
      Math.abs(previousIdeal.y - ideal.y) > 1e-8;
    const zChanged = Math.abs(previousIdeal.z - ideal.z) > 1e-8;
    if (xyChanged && zChanged)
      throw Error(`Línea ${line}: mueve Z por separado de XY`);
    previousIdeal = ideal;
    const next = quantize(ideal),
      xy = current.x !== next.x || current.y !== next.y,
      vertical = current.z !== next.z;
    if (xy && vertical)
      throw Error(`Línea ${line}: mueve Z por separado de XY`);
    current = next;
    const number = (v: number) => String(Number(v.toFixed(4)));
    if (xy) return [`G1 X${number(next.x)} Y${number(next.y)}`];
    if (vertical) return [`G1 Z${number(next.z)}`];
    return [];
  });
}
