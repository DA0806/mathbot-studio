import type { Vec } from "./core/motion";
import { PhysicalView3D } from "./View3D";

export default function PhysicalView({
  pose,
  a,
  b,
  safe,
}: {
  pose?: { x: number | null; y: number | null; z: number | null };
  a: Vec;
  b: Vec;
  safe: number;
}) {
  const validPlan =
    [a.x, a.y, a.z, b.x, b.y, b.z, safe].every(Number.isFinite) &&
    a.x >= 0 &&
    a.x <= 237 &&
    b.x >= 0 &&
    b.x <= 237 &&
    a.y >= 0 &&
    a.y <= 295 &&
    b.y >= 0 &&
    b.y <= 295 &&
    safe >= 0 &&
    safe < a.z &&
    safe < b.z &&
    a.z <= 48 &&
    b.z <= 48;
  const xyPose =
    pose?.x != null && pose.y != null ? { x: pose.x, y: pose.y } : undefined;
  const fullPose =
    xyPose && pose?.z != null ? { ...xyPose, z: pose.z } : undefined;
  const project = (p: Vec) =>
    `${p.x + p.y * 0.35 + 10},${p.y * 0.3 + p.z + 10}`;
  const route = validPlan
    ? [
        ...(fullPose ? [fullPose, { ...fullPose, z: safe }] : []),
        { ...a, z: safe },
        a,
        { ...a, z: safe },
        { ...b, z: safe },
        b,
        { ...b, z: safe },
      ]
    : [];
  return (
    <div>
      <p>
        Área física configurada 237 × 295 × 48 mm. Verde: plan DRY; punto
        blanco: posición estimada reportada, no medición.
      </p>
      <div className="settings">
        <div>
          <strong>Vista superior XY</strong>
          <svg
            viewBox="-5 -5 247 305"
            role="img"
            aria-label="Área física y plan DRY en XY"
          >
            <rect
              x="0"
              y="0"
              width="237"
              height="295"
              fill="none"
              stroke="#778582"
            />
            {validPlan && (
              <polyline
                points={[...(xyPose ? [xyPose] : []), a, b]
                  .map((p) => `${p.x},${p.y}`)
                  .join(" ")}
                fill="none"
                stroke="#a8e466"
                strokeWidth="2"
              />
            )}
            {xyPose && (
              <circle cx={xyPose.x} cy={xyPose.y} r="4" fill="white" />
            )}
          </svg>
        </div>
        <div>
          <strong>Proyección XYZ · Z hacia abajo</strong>
          <svg
            viewBox="0 0 360 160"
            role="img"
            aria-label="Proyección física XYZ y plan DRY"
          >
            <polyline
              points={[
                { x: 0, y: 0, z: 0 },
                { x: 237, y: 0, z: 0 },
                { x: 237, y: 295, z: 0 },
                { x: 0, y: 295, z: 0 },
                { x: 0, y: 0, z: 0 },
              ]
                .map(project)
                .join(" ")}
              fill="none"
              stroke="#778582"
            />
            {route.length > 0 && (
              <polyline
                points={route.map(project).join(" ")}
                fill="none"
                stroke="#a8e466"
                strokeWidth="2"
              />
            )}
            {fullPose && (
              <circle
                cx={fullPose.x + fullPose.y * 0.35 + 10}
                cy={fullPose.y * 0.3 + fullPose.z + 10}
                r="4"
                fill="white"
              />
            )}
          </svg>
        </div>
      </div>
      {!fullPose && (
        <p>
          Posición XYZ desconocida o incompleta; no se representa un cabezal en
          3D ni se muestra la aproximación inicial completa.
        </p>
      )}
      <p>
        Vista 3D interactiva: Z=0 arriba; un punto aparece solo con XYZ
        disponible.
      </p>
      <div className="three">
        <PhysicalView3D pose={fullPose} route={route} />
      </div>
    </div>
  );
}
