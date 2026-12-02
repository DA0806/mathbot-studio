import { all, create } from "mathjs";
import type { Vec } from "./motion";
const math = create(all);
const allowed = new Set([
  "sin",
  "cos",
  "tan",
  "sqrt",
  "abs",
  "exp",
  "log",
  "pi",
  "e",
  "t",
]);
function compile(expr: string) {
  const node = math.parse(expr);
  node.traverse((n) => {
    if (
      ![
        "OperatorNode",
        "ConstantNode",
        "ParenthesisNode",
        "SymbolNode",
        "FunctionNode",
      ].includes(n.type)
    )
      throw Error("Expresión no permitida");
    if (n.type === "SymbolNode") {
      const name = (n as unknown as { name: string }).name;
      if (!allowed.has(name)) throw Error("Símbolo no permitido: " + name);
    }
    if (n.type === "FunctionNode") {
      const fn = (n as unknown as { fn: { type: string; name: string } }).fn;
      if (fn.type !== "SymbolNode" || !allowed.has(fn.name))
        throw Error("Función no permitida");
    }
  });
  return node.compile();
}
export function evaluate(expr: string, t: number): number {
  const v = compile(expr).evaluate({ t });
  if (typeof v !== "number" || !Number.isFinite(v))
    throw Error("Resultado no finito");
  return v;
}
export function generate(
  expressions: [string, string, string],
  a: number,
  b: number,
  count: number,
  scale: number,
  offset: Vec,
): Vec[] {
  if (
    !Number.isInteger(count) ||
    count < 2 ||
    count > 10000 ||
    ![a, b, scale, ...Object.values(offset)].every(Number.isFinite) ||
    a >= b
  )
    throw Error("Parámetros inválidos");
  const compiled = expressions.map(compile);
  return Array.from({ length: count }, (_, i) => {
    const t = a + ((b - a) * i) / (count - 1);
    const v = compiled.map((c) => c.evaluate({ t }));
    if (v.some((n) => typeof n !== "number" || !Number.isFinite(n)))
      throw Error("Resultado no finito");
    return {
      x: offset.x + scale * v[0],
      y: offset.y + scale * v[1],
      z: offset.z + scale * v[2],
    };
  });
}
export function originalPetals(): Vec[][] {
  return [
    [Math.PI / 6, (5 * Math.PI) / 6, 3, -2],
    [(3 * Math.PI) / 4, (5 * Math.PI) / 4, 2, 2],
  ].map(([a, b, k, c]) =>
    Array.from({ length: 4001 }, (_, i) => {
      const t = a + ((b - a) * i) / 4000,
        r = c * Math.cos(k * t);
      return {
        x: 130 - 51.52 * r * Math.cos(t),
        y: 153 + 51.52 * r * Math.sin(t),
        z: 0,
      };
    }),
  );
}
export function toGcode(paths: Vec[][], feed: number) {
  return [
    "G21",
    "G90",
    ...paths.flatMap((path) =>
      path.map(
        (p) =>
          `G1 X${p.x.toFixed(3)} Y${p.y.toFixed(3)} Z${p.z.toFixed(3)} F${feed}`,
      ),
    ),
  ].join("\n");
}
