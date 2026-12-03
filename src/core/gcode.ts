import { distance, validatePoint, zero, type Vec } from "./motion";
export type Segment = {
  from: Vec;
  to: Vec;
  feed: number;
  line: number;
  motion: 0 | 1;
};
export type Program = { segments: Segment[]; length: number; source: string };
export function parseGcode(
  source: string,
  start: Vec,
  limits: Vec,
  maxFeed: number,
  initialOffset: Vec = zero(),
): Program {
  let p = { ...start },
    offset = { ...initialOffset },
    absolute = true,
    unit = 1,
    feed = 300,
    motion: 0 | 1 = 1;
  const segments: Segment[] = [];
  validatePoint(p, limits, feed, maxFeed);
  source.split(/\r?\n/).forEach((raw, i) => {
    const line = raw
      .replace(/\([^()]*\)/g, "")
      .replace(/;.*$/, "")
      .trim()
      .toUpperCase();
    if (!line) return;
    const matches = [...line.matchAll(/([A-Z])\s*([+-]?(?:\d+\.?\d*|\.\d+))/g)];
    if (
      !matches.length ||
      line.replace(/([A-Z])\s*([+-]?(?:\d+\.?\d*|\.\d+))/g, "").trim()
    )
      throw Error(`Línea ${i + 1}: sintaxis no soportada`);
    const words = matches.map((m) => ({ k: m[1], v: Number(m[2]) })),
      codes = words.filter((w) => w.k === "G").map((w) => w.v);
    if (
      words.some(
        (w) =>
          !Number.isFinite(w.v) || !["G", "X", "Y", "Z", "F"].includes(w.k),
      ) ||
      codes.some((g) => ![0, 1, 20, 21, 90, 91, 92].includes(g))
    )
      throw Error(`Línea ${i + 1}: comando no soportado`);
    if (
      codes.filter((g) => [0, 1, 92].includes(g)).length > 1 ||
      ["X", "Y", "Z", "F"].some(
        (k) => words.filter((w) => w.k === k).length > 1,
      ) ||
      (codes.includes(20) && codes.includes(21)) ||
      (codes.includes(90) && codes.includes(91))
    )
      throw Error(`Línea ${i + 1}: palabras ambiguas`);
    if (codes.includes(20)) unit = 25.4;
    if (codes.includes(21)) unit = 1;
    if (codes.includes(90)) absolute = true;
    if (codes.includes(91)) absolute = false;
    const f = words.find((w) => w.k === "F");
    if (f) feed = f.v * unit;
    const axes = words.filter((w) => ["X", "Y", "Z"].includes(w.k));
    if (codes.includes(92)) {
      for (const w of axes) {
        const k = w.k.toLowerCase() as keyof Vec;
        offset[k] = p[k] - w.v * unit;
      }
      return;
    }
    if (codes.includes(0)) motion = 0;
    if (codes.includes(1)) motion = 1;
    if (axes.length) {
      const next = { ...p };
      for (const w of axes) {
        const k = w.k.toLowerCase() as keyof Vec;
        next[k] = absolute ? w.v * unit + offset[k] : p[k] + w.v * unit;
      }
      validatePoint(next, limits, feed, maxFeed);
      segments.push({ from: { ...p }, to: next, feed, line: i + 1, motion });
      p = next;
    } else if (f) validatePoint(p, limits, feed, maxFeed);
  });
  return {
    segments,
    length: segments.reduce((sum, s) => sum + distance(s.from, s.to), 0),
    source,
  };
}
