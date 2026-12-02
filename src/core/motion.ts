export type Vec = { x: number; y: number; z: number };
export const zero = (): Vec => ({ x: 0, y: 0, z: 0 });
export const referenceLimits: Vec = { x: 331, y: 305, z: 120 };
export function validatePoint(
  p: Vec,
  limits: Vec,
  feed: number,
  maxFeed: number,
) {
  if (
    ![...Object.values(p), ...Object.values(limits), feed, maxFeed].every(
      Number.isFinite,
    ) ||
    Object.values(limits).some((v) => v <= 0) ||
    feed <= 0 ||
    feed > maxFeed ||
    maxFeed <= 0
  )
    throw Error("Coordenadas, límites o velocidad inválidos");
  if ((["x", "y", "z"] as const).some((k) => p[k] < 0 || p[k] > limits[k]))
    throw Error("Trayectoria fuera de los límites configurados");
}
export const distance = (a: Vec, b: Vec) =>
  Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
