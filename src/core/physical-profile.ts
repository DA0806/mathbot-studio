import type { Vec } from "./motion";

export const COMMIT = "1f3bcf236341b088251353026ab3757dd101e4d4";
type Axis = {
  steps_per_mm: number;
  max_feed_mm_s: number;
  max_accel_mm_s2: number;
  travel_mm: number;
  home_direction: -1 | 1;
  invert_direction: boolean;
  endstop_inverting: boolean;
};
export type PhysicalProfile = {
  schema: 1;
  machine: "MATHBOT-XYZ";
  firmware: { release: "2.1.3"; commit: typeof COMMIT };
  calibration: {
    axes: Record<keyof Vec, Axis>;
    homing_feed_mm_min: Vec;
    work: {
      origin_mm: Vec;
      pen_contact_z_mm: number;
      safe_z_mm: number;
      magnet_offset_mm: Vec;
      sensor_offset_mm: Vec;
    };
  };
  drivers: { type: "DRV8825"; microsteps: Vec; vref_v: Vec; rsense_ohm: Vec };
  review: { operator: string; date: string; evidence: string };
  aux: { enabled: false };
};
const keys = (v: any, names: string[]) =>
  v &&
  typeof v === "object" &&
  !Array.isArray(v) &&
  Object.keys(v).sort().join() === names.sort().join();
const finite = (v: unknown): v is number =>
  typeof v === "number" && Number.isFinite(v);
const vec = (v: any, positive = false) =>
  keys(v, ["x", "y", "z"]) &&
  [v.x, v.y, v.z].every((n) => finite(n) && (!positive || n > 0));
export function validateProfile(v: any): asserts v is PhysicalProfile {
  const bad = () => {
    throw Error("Manifiesto inválido o incompleto; revisa todos los campos");
  };
  if (
    !keys(v, [
      "schema",
      "machine",
      "firmware",
      "calibration",
      "drivers",
      "review",
      "aux",
    ]) ||
    v.schema !== 1 ||
    v.machine !== "MATHBOT-XYZ" ||
    !keys(v.firmware, ["release", "commit"]) ||
    v.firmware.release !== "2.1.3" ||
    v.firmware.commit !== COMMIT ||
    !keys(v.aux, ["enabled"]) ||
    v.aux.enabled !== false
  )
    return bad();
  const c = v.calibration,
    d = v.drivers,
    r = v.review;
  if (
    !keys(c, ["axes", "homing_feed_mm_min", "work"]) ||
    !keys(c.axes, ["x", "y", "z"]) ||
    !vec(c.homing_feed_mm_min, true)
  )
    return bad();
  for (const k of ["x", "y", "z"]) {
    const a = c.axes[k];
    if (
      !keys(a, [
        "steps_per_mm",
        "max_feed_mm_s",
        "max_accel_mm_s2",
        "travel_mm",
        "home_direction",
        "invert_direction",
        "endstop_inverting",
      ]) ||
      ![a.steps_per_mm, a.max_feed_mm_s, a.max_accel_mm_s2, a.travel_mm].every(
        (n) => finite(n) && n > 0,
      ) ||
      !Number.isInteger(a.travel_mm) ||
      !Number.isInteger(a.max_accel_mm_s2) ||
      ![-1, 1].includes(a.home_direction) ||
      typeof a.invert_direction !== "boolean" ||
      typeof a.endstop_inverting !== "boolean" ||
      c.homing_feed_mm_min[k] > a.max_feed_mm_s * 60
    )
      return bad();
  }
  const w = c.work;
  if (
    !keys(w, [
      "origin_mm",
      "pen_contact_z_mm",
      "safe_z_mm",
      "magnet_offset_mm",
      "sensor_offset_mm",
    ]) ||
    !vec(w.origin_mm) ||
    !vec(w.magnet_offset_mm) ||
    !vec(w.sensor_offset_mm) ||
    !finite(w.pen_contact_z_mm) ||
    !finite(w.safe_z_mm) ||
    !["x", "y", "z"].every(
      (k) => w.origin_mm[k] >= 0 && w.origin_mm[k] <= c.axes[k].travel_mm,
    ) ||
    w.pen_contact_z_mm < 0 ||
    w.pen_contact_z_mm > w.safe_z_mm ||
    w.safe_z_mm > c.axes.z.travel_mm
  )
    return bad();
  if (
    !keys(d, ["type", "microsteps", "vref_v", "rsense_ohm"]) ||
    d.type !== "DRV8825" ||
    !vec(d.microsteps, true) ||
    !vec(d.vref_v, true) ||
    !vec(d.rsense_ohm, true) ||
    ![d.microsteps.x, d.microsteps.y, d.microsteps.z].every((n) =>
      [1, 2, 4, 8, 16, 32].includes(n),
    )
  )
    return bad();
  if (
    !keys(r, ["operator", "date", "evidence"]) ||
    ![r.operator, r.date, r.evidence].every(
      (s) => typeof s === "string" && s.trim(),
    ) ||
    !/^\d{4}-\d{2}-\d{2}$/.test(r.date) ||
    Number.isNaN(Date.parse(r.date)) ||
    new Date(r.date).toISOString().slice(0, 10) !== r.date ||
    r.date.startsWith("0000")
  )
    return bad();
}
export async function readProfile(bytes: Uint8Array) {
  const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  const profile: unknown = JSON.parse(text);
  validateProfile(profile);
  const digest = await crypto.subtle.digest("SHA-256", bytes.slice().buffer);
  return {
    profile,
    hash: Array.from(new Uint8Array(digest), (n) =>
      n.toString(16).padStart(2, "0"),
    ).join(""),
    bytes,
  };
}
// Retained for simulation callers: importing a file never installs or arms hardware.
export const physicalMotionAvailable = (): false => false;
