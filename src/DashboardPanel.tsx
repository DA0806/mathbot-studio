import { useEffect, useState } from "react";
import type { DashboardDiagnostic } from "./core/dashboard-diagnostic";
import { estimateTransport } from "./core/dashboard-v3";
import type { Vec } from "./core/motion";
import {
  planDashboardProgram,
  identityTransform,
  type DashboardTransform,
} from "./core/dashboard-plan";
import PhysicalView from "./PhysicalView";
import CalibrationPanel from "./CalibrationPanel";
import { PhysicalView3D } from "./View3D";

export default function DashboardPanel({
  session,
  source,
  virtual,
}: {
  session: DashboardDiagnostic | null;
  source: string;
  virtual: boolean;
}) {
  const [a, setA] = useState<Vec>({ x: 0, y: 0, z: 1 });
  const [b, setB] = useState<Vec>({ x: 1, y: 0, z: 1 });
  const [safe, setSafe] = useState(0);
  const [target, setTarget] = useState<Vec>({ x: 0, y: 0, z: 0 });
  const [error, setError] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [step, setStep] = useState(1);
  const [actionBusy, setBusy] = useState(false);
  const [statusBusy, setStatusBusy] = useState(false);
  const busy = actionBusy || statusBusy;
  const [plan, setPlan] = useState("");
  const [planKey, setPlanKey] = useState("");
  const [reviewedPlan, setReviewedPlan] = useState(false);
  const [progress, setProgress] = useState("");
  const [useTransform, setUseTransform] = useState(false);
  const [transform, setTransform] =
    useState<DashboardTransform>(identityTransform);
  const [preview, setPreview] = useState<Vec[]>([]);
  const [plannedCommands, setPlannedCommands] = useState<string[]>([]);
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  useEffect(() => {
    setConfirmed(false);
    setPlanKey("");
    setReviewedPlan(false);
  }, [session]);
  const fresh = !!session?.updatedAt && now - session.updatedAt < 5000;
  const reviewKey = JSON.stringify([
    source,
    session?.position,
    useTransform,
    transform,
  ]);
  let estimate: number | undefined;
  try {
    estimate = estimateTransport(a, b, safe);
  } catch {
    /* invalid input shown below */
  }
  const fields = (name: string, point: Vec, setPoint: (v: Vec) => void) =>
    (["x", "y", "z"] as const).map((axis) => (
      <label key={name + axis}>
        {name} {axis.toUpperCase()} mm
        <input
          type="number"
          value={point[axis]}
          onChange={(e) =>
            setPoint({
              ...point,
              [axis]: e.target.value === "" ? NaN : Number(e.target.value),
            })
          }
        />
      </label>
    ));
  const query = async (command: "PING" | "STATUS" | "POS" | "M119" | "S") => {
    const concurrent = actionBusy && command === "STATUS";
    if (concurrent) setStatusBusy(true);
    else setBusy(true);
    try {
      await session?.query(command);
      setError("");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      if (concurrent) setStatusBusy(false);
      else setBusy(false);
    }
  };
  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    try {
      await action();
      setError("Consulta STATUS para actualizar el estado antes de continuar.");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="panel-body">
      <div className="task-title">
        MATHBOT Dashboard v3{" "}
        <span>
          {virtual ? "SIMULACIÓN DE PROTOCOLO" : "CONTROL SUPERVISADO"}
        </span>
      </div>
      {virtual && (
        <p>
          Simulador sin USB: los movimientos usan un retraso breve fijo y las
          fases se agrupan al terminar. Los finales y sensor están simulados; no
          valida el comportamiento físico ni la temporización real.
        </p>
      )}
      <p>
        {session
          ? session.identified
            ? "Banner v3 identificado"
            : "Esperando el banner completo. Si no llega, desconecta y vuelve a conectar para reiniciar el controlador."
          : "Conecta USB para consultar el controlador."}{" "}
        El control disponible es supervisado; PICK está bloqueado.
      </p>
      <p>
        Área configurada: 237 × 295 × 48 mm · X/Y 200 pulsos/mm · Z 2000
        pulsos/mm · Z aumenta hacia abajo. Los valores son nominales, no
        precisión medida.
      </p>
      <div className="actions">
        {(["PING", "STATUS", "POS", "M119", "S"] as const).map((cmd) => (
          <button
            key={cmd}
            disabled={
              !session?.identified ||
              statusBusy ||
              (actionBusy &&
                !(cmd === "STATUS" && session.canQueryStatusDuringAction))
            }
            onClick={() => void query(cmd)}
          >
            {cmd}
          </button>
        ))}
      </div>
      {session?.firmwareMagnetEstimateMs !== undefined && (
        <p>
          Presupuesto informado por el firmware:{" "}
          {session.firmwareMagnetEstimateMs} ms. Corresponde al imán, no a la
          duración total del ciclo.
        </p>
      )}
      <p>
        Estado{" "}
        {fresh && session?.status
          ? `ARM=${+session.status.armed} MOV=${+session.status.moving} IMAN=${+session.status.magnet} AUTO=${+session.status.automatic} RESTANTE_MS≈${Math.max(0, session.status.remainingMs - (session.status.magnet ? Math.max(0, now - session.updatedAt!) : 0))}`
          : "desconocido o desactualizado; consulta STATUS"}
      </p>
      {!fresh && session?.status?.magnet && session.updatedAt && (
        <p>
          Cuenta local estimada sin confirmación reciente:{" "}
          {Math.max(
            0,
            session.status.remainingMs - Math.max(0, now - session.updatedAt),
          )}{" "}
          ms. Cero no confirma el apagado; consulta STATUS.
        </p>
      )}
      {session?.stopState !== "ninguna" && session && (
        <p>
          Parada:{" "}
          {session.stopState === "confirmada"
            ? "eventos STOP y referencias invalidadas recibidos"
            : session.stopState === "transmitida"
              ? "transmitida, sin confirmación completa"
              : "solicitada, transmisión pendiente"}
          .
        </p>
      )}
      {session?.mayBeMagnetOn && (
        <p className="message">
          El imán puede seguir activo; consulta STATUS o usa M5 antes de
          desconectar. Si se perdió el enlace, actúa mediante la parada física.
        </p>
      )}
      {session?.magnetTimedOut && (
        <p className="message">
          El controlador informó el apagado automático del imán. Esto no indica
          si la pieza sigue sujeta.
        </p>
      )}
      {session?.automaticPhase && (
        <p>
          Última etapa automática reportada:{" "}
          {session.automaticPhase.replaceAll("_", " ")}. La etapa no mide la
          posición real.
        </p>
      )}
      <p>
        Posición estimada:{" "}
        {fresh && session?.position
          ? (["x", "y", "z"] as const)
              .map((k) => `${k.toUpperCase()}=${session.position![k] ?? "NA"}`)
              .join(" ")
          : "desconocida"}
        . NA indica eje sin referencia.
      </p>
      <p>
        Finales:{" "}
        {fresh && session?.limits
          ? `X=${+session.limits.x} Y=${+session.limits.y}`
          : "desconocidos"}{" "}
        · Sensor lógico:{" "}
        {fresh && session?.sensor ? +session.sensor.metal : "desconocido"}. Una
        lectura 0 también puede indicar conexión abierta; IMAN=1 no confirma
        sujeción.
      </p>
      <label>
        <input
          type="checkbox"
          checked={confirmed}
          onChange={(e) => {
            setConfirmed(e.target.checked);
            if (!e.target.checked) session?.revokeAuthorization();
          }}
        />{" "}
        He verificado el área, los sentidos, los finales y la parada física y
        supervisaré la sesión.
      </label>
      <div className="actions">
        <button
          disabled={!session || !confirmed || busy}
          onClick={() => void run(() => session!.arm(confirmed))}
        >
          Autorizar y armar
        </button>
      </div>
      <label>
        Incremento mm{" "}
        <select value={step} onChange={(e) => setStep(Number(e.target.value))}>
          {[0.1, 0.5, 1, 5, 10].map((n) => (
            <option key={n} value={n}>
              {n}
            </option>
          ))}
        </select>
      </label>
      <div className="actions">
        {(["x", "y", "z"] as const).flatMap((axis) =>
          [-1, 1].map((sign) => (
            <button
              key={axis + sign}
              disabled={!session || busy || !confirmed}
              onClick={() =>
                void run(() => session!.moveRelative(axis, sign * step))
              }
            >
              {axis.toUpperCase()}
              {sign > 0 ? "+" : "−"} {step} mm
            </button>
          )),
        )}
      </div>
      <div className="settings">{fields("Destino", target, setTarget)}</div>
      <p>
        Destino absoluto: X {target.x}, Y {target.y}, Z {target.z} mm. Z y XY
        deben cambiar en órdenes separadas.
      </p>
      <button
        disabled={!session || busy || !confirmed}
        onClick={() => {
          if (
            window.confirm(
              `¿Mover al destino X ${target.x}, Y ${target.y}, Z ${target.z} mm bajo supervisión?`,
            )
          )
            void run(() => session!.moveAbsolute(target));
        }}
      >
        Mover absoluto supervisado
      </button>
      <p>
        El imán ordenado no confirma sujeción. Al apagarlo, una pieza puede
        caer. OFF libera también Z.
      </p>
      <div className="actions">
        <button
          disabled={!session || busy || !confirmed}
          onClick={() => {
            if (window.confirm("¿Activar el electroimán bajo supervisión?"))
              void run(() => session!.magnetOn(true));
          }}
        >
          Activar imán M3
        </button>
        <button
          disabled={!session || busy}
          onClick={() => {
            if (
              window.confirm(
                "Al apagar el imán puede caer una pieza. ¿Continuar?",
              )
            )
              void run(() => session!.magnetOff());
          }}
        >
          Apagar imán M5
        </button>
        <button
          disabled={!session || busy}
          onClick={() => {
            if (
              window.confirm(
                "OFF libera Z y puede caer. ¿Está Z asegurado y deseas deshabilitar todos los motores?",
              )
            )
              void run(() => session!.off(true));
          }}
        >
          Deshabilitar motores OFF
        </button>
      </div>
      <CalibrationPanel />
      <details>
        <summary>Referencia asistida</summary>
        <p>
          HX- y HY-/HY+ buscan hasta 5 mm y retroceden 5 mm. Confirma
          físicamente sentido y correspondencia de finales; un final activo
          impide el procedimiento. HY+ asigna Y máximo tras el retroceso, los
          sentidos negativos asignan cero. REFZ y ZERO son declaraciones
          manuales, no mediciones. No existe homing Z.
        </p>
        <p>
          Ajustes J: únicamente con eje sin referencia; el firmware no puede
          verificar límites virtuales. Supervisa cada desplazamiento.
        </p>
        <div className="actions">
          {(["x", "y", "z"] as const).flatMap((axis) =>
            [-1, 1].map((sign) => (
              <button
                key={axis + sign}
                disabled={!session || busy || !confirmed}
                onClick={() => {
                  if (
                    window.confirm(
                      `¿Ajustar ${axis.toUpperCase()} ${sign * step} mm sin referencia y bajo supervisión?`,
                    )
                  )
                    void run(() =>
                      session!.jogUnreferenced(axis, sign * step, true),
                    );
                }}
              >
                J{axis.toUpperCase()}
                {sign > 0 ? "+" : "−"} {step} mm
              </button>
            )),
          )}
        </div>
        <div className="actions">
          {(["HX-", "HY-", "HY+", "REFZ", "ZERO", "UNREF"] as const).map(
            (command) => (
              <button
                key={command}
                disabled={!session || busy || !confirmed}
                onClick={() => {
                  if (
                    window.confirm(
                      `¿Confirmas ${command} supervisado, con la posición y sentidos físicos verificados?`,
                    )
                  )
                    void run(() => session!.reference(command, true));
                }}
              >
                {command}
              </button>
            ),
          )}
        </div>
      </details>
      <details>
        <summary>Analizar programa G-code</summary>
        <p>
          Se interpreta el programa cargado desde la posición estimada
          reportada. Z combinado con XY se rechaza. F no controla la velocidad
          del firmware; revisa toda la ruta antes de cualquier ejecución. Cada
          segmento espera la confirmación y una nueva consulta STATUS.
        </p>
        <label>
          <input
            type="checkbox"
            checked={useTransform}
            onChange={(e) => setUseTransform(e.target.checked)}
          />{" "}
          Aplicar transformación de coordenadas explícita
        </label>
        {useTransform && (
          <div className="settings">
            {(["x", "y", "z"] as const).map((axis) => (
              <label key={axis}>
                Offset de cabezal {axis.toUpperCase()} mm (se suma)
                <input
                  type="number"
                  value={transform.headOffset?.[axis] ?? 0}
                  onChange={(e) =>
                    setTransform({
                      ...transform,
                      headOffset: {
                        x: 0,
                        y: 0,
                        z: 0,
                        ...transform.headOffset,
                        [axis]: Number(e.target.value),
                      },
                    })
                  }
                />
              </label>
            ))}
          </div>
        )}
        {useTransform && (
          <div className="settings">
            <label>
              Escala uniforme
              <input
                type="number"
                value={transform.scale}
                onChange={(e) =>
                  setTransform({ ...transform, scale: Number(e.target.value) })
                }
              />
            </label>
            <label>
              Rotación XY grados
              <input
                type="number"
                value={transform.rotationDeg}
                onChange={(e) =>
                  setTransform({
                    ...transform,
                    rotationDeg: Number(e.target.value),
                  })
                }
              />
            </label>
            {(["x", "y", "z"] as const).map((axis) => (
              <label key={axis}>
                Traslación {axis.toUpperCase()} mm
                <input
                  type="number"
                  value={transform.offset[axis]}
                  onChange={(e) =>
                    setTransform({
                      ...transform,
                      offset: {
                        ...transform.offset,
                        [axis]: Number(e.target.value),
                      },
                    })
                  }
                />
              </label>
            ))}
            <label>
              Sentido Z{" "}
              <select
                value={transform.zDirection}
                onChange={(e) =>
                  setTransform({
                    ...transform,
                    zDirection: Number(e.target.value) as 1 | -1,
                  })
                }
              >
                <option value={1}>Positivo hacia abajo</option>
                <option value={-1}>Invertir Z de origen</option>
              </select>
            </label>
          </div>
        )}
        <button
          disabled={
            !source ||
            !fresh ||
            !session?.position ||
            [session.position.x, session.position.y, session.position.z].some(
              (v) => v === null,
            )
          }
          onClick={() => {
            try {
              const p = session!.position!;
              const initial = {
                x: p.x!,
                y: p.y!,
                z: p.z!,
              };
              const commands = planDashboardProgram(
                source,
                initial,
                useTransform ? transform : identityTransform,
              );
              let point = initial;
              const points = [
                point,
                ...commands.map((command) => {
                  point = { ...point };
                  for (const word of command.split(" ").slice(1))
                    point[word[0].toLowerCase() as keyof Vec] = Number(
                      word.slice(1),
                    );
                  return point;
                }),
              ];
              setPreview(points);
              setPlannedCommands(commands);
              setPlan(`${commands.length} órdenes:\n${commands.join("\n")}`);
              setPlanKey(reviewKey);
              setReviewedPlan(false);
            } catch (e) {
              setPlan((e as Error).message);
              setPlanKey("");
              setPreview([]);
              setPlannedCommands([]);
            }
          }}
        >
          Validar y previsualizar órdenes
        </button>
        <pre>{plan}</pre>
        {planKey === reviewKey && plannedCommands.length > 0 && (
          <button
            onClick={() => {
              const url = URL.createObjectURL(
                new Blob(
                  [
                    JSON.stringify(
                      {
                        transform: useTransform ? transform : identityTransform,
                        initialPosition: preview[0],
                        commands: plannedCommands,
                      },
                      null,
                      2,
                    ),
                  ],
                  { type: "application/json" },
                ),
              );
              const link = document.createElement("a");
              link.href = url;
              link.download = "plan-dashboard.json";
              link.click();
              URL.revokeObjectURL(url);
            }}
          >
            Exportar plan y transformación JSON
          </button>
        )}
        {preview.length > 1 && planKey === reviewKey && (
          <>
            <p>
              Dimensiones de la trayectoria planificada:{" "}
              {(["x", "y", "z"] as const)
                .map(
                  (axis) =>
                    `${axis.toUpperCase()} ${(Math.max(...preview.map((p) => p[axis])) - Math.min(...preview.map((p) => p[axis]))).toFixed(3)} mm`,
                )
                .join(" · ")}
            </p>
            <svg
              viewBox="-5 -5 247 305"
              role="img"
              aria-label="Vista XY del programa planificado"
            >
              <rect width="237" height="295" fill="none" stroke="#778582" />
              <polyline
                points={preview.map((p) => `${p.x},${p.y}`).join(" ")}
                fill="none"
                stroke="#a8e466"
                strokeWidth="1"
              />
            </svg>
          </>
        )}
        {preview.length > 1 && planKey === reviewKey && (
          <div className="three">
            <PhysicalView3D pose={preview[0]} route={preview} />
          </div>
        )}
        <label>
          <input
            type="checkbox"
            checked={reviewedPlan && planKey === reviewKey}
            onChange={(e) => setReviewedPlan(e.target.checked)}
          />{" "}
          He revisado este programa, la posición inicial y el espacio despejado.
        </label>
        <button
          disabled={
            !session ||
            !confirmed ||
            busy ||
            !fresh ||
            !reviewedPlan ||
            planKey !== reviewKey
          }
          onClick={() => {
            if (
              window.confirm(
                virtual
                  ? "¿Ejecutar el programa en el simulador?"
                  : "El programa moverá físicamente el robot. ¿Confirmas supervisión durante toda la trayectoria?",
              )
            ) {
              setReviewedPlan(false);
              void run(() =>
                session!.executeProgram(
                  source,
                  true,
                  (done, total) =>
                    setProgress(
                      `${done}/${total} órdenes confirmadas; posiciones reportadas, no medidas`,
                    ),
                  useTransform ? transform : identityTransform,
                ),
              );
            }
          }}
        >
          Ejecutar programa supervisado
        </button>
        {progress && <p>{progress}</p>}
      </details>
      <details>
        <summary>Previsualizar presupuesto de transporte</summary>
        <p>
          DRY mueve el robot físico sin imán; PICK no verifica el sensor en
          recogida y permanece bloqueado. El presupuesto no representa la
          duración total del ciclo.
        </p>
        <div className="settings">
          {fields("A", a, setA)}
          {fields("B", b, setB)}
          <label>
            Z segura mm
            <input
              type="number"
              value={safe}
              onChange={(e) =>
                setSafe(e.target.value === "" ? NaN : Number(e.target.value))
              }
            />
          </label>
        </div>
        <p>
          {estimate === undefined
            ? "Coordenadas o altura segura inválidas"
            : `Presupuesto estimado: ${estimate} ms; margen: ${30000 - estimate} ms. ${estimate >= 30000 ? "El firmware lo rechaza." : "Requiere validación y supervisión."}`}
        </p>
        <PhysicalView
          pose={fresh ? session?.position : undefined}
          a={a}
          b={b}
          safe={safe}
        />
        <button
          disabled={
            !session ||
            busy ||
            !confirmed ||
            estimate === undefined ||
            estimate >= 30000
          }
          onClick={() => {
            if (
              window.confirm(
                virtual
                  ? "DRY se ejecutará en el simulador sin hardware. ¿Continuar?"
                  : "DRY moverá físicamente el robot sin imán por toda la trayectoria. ¿Confirmas la supervisión y el área despejada?",
              )
            )
              void run(() => session!.dry(a, b, safe, true));
          }}
        >
          {virtual ? "Ejecutar DRY virtual" : "Ejecutar DRY físico supervisado"}
        </button>
      </details>
      <p>
        Una desconexión USB no garantiza la detención del robot. Utiliza una
        parada física independiente. La activación del imán o su desactivación
        puede soltar la pieza.
      </p>
      {error && <p className="message">{error}</p>}
    </div>
  );
}
