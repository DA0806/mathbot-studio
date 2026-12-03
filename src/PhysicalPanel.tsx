import { useState } from "react";
import type { MarlinDiagnostic } from "./core/marlin";
import {
  COMMIT,
  readProfile,
  type PhysicalProfile,
} from "./core/physical-profile";
import type { Vec } from "./core/motion";

const axis = {
  steps_per_mm: null,
  max_feed_mm_s: null,
  max_accel_mm_s2: null,
  travel_mm: null,
  home_direction: null,
  invert_direction: null,
  endstop_inverting: null,
};
const xyz = { x: null, y: null, z: null };
const template = JSON.stringify(
  {
    schema: 1,
    machine: "MATHBOT-XYZ",
    firmware: { release: "2.1.3", commit: COMMIT },
    calibration: {
      axes: { x: axis, y: axis, z: axis },
      homing_feed_mm_min: xyz,
      work: {
        origin_mm: xyz,
        pen_contact_z_mm: null,
        safe_z_mm: null,
        magnet_offset_mm: xyz,
        sensor_offset_mm: xyz,
      },
    },
    drivers: { type: "DRV8825", microsteps: xyz, vref_v: xyz, rsense_ohm: xyz },
    review: { operator: "", date: "", evidence: "" },
    aux: { enabled: false },
  },
  null,
  2,
);
type Loaded = { profile: PhysicalProfile; hash: string; bytes: Uint8Array };
export default function PhysicalPanel({
  session,
  source,
  onStop,
}: {
  session: MarlinDiagnostic | null;
  source: string;
  onStop: () => void;
}) {
  const [draft, setDraft] = useState(template),
    [loaded, setLoaded] = useState<Loaded | null>(null),
    [reviewed, setReviewed] = useState(false),
    [busy, setBusy] = useState(false),
    [version, setVersion] = useState(0),
    [message, setMessage] = useState(""),
    [target, setTarget] = useState<Vec>({ x: 0, y: 0, z: 0 }),
    [feed, setFeed] = useState(100),
    [step, setStep] = useState(1);
  const [selectedAxis, selectAxis] = useState<keyof Vec>("x"),
    [calc, setCalc] = useState({
      steps: "",
      micro: "",
      pitch: "",
      teeth: "",
      lead: "",
      ordered: "",
      measured: "",
      current: "",
    });
  const [programReview, setProgramReview] = useState("");
  let data: any;
  try {
    data = JSON.parse(draft);
  } catch {
    data = null;
  }
  const setField = (path: string[], value: unknown) => {
    try {
      const next = JSON.parse(draft);
      let item = next;
      for (const key of path.slice(0, -1)) item = item[key];
      item[path.at(-1)!] = value;
      session?.disarm();
      setDraft(JSON.stringify(next, null, 2));
      setLoaded(null);
      setReviewed(false);
    } catch {
      setMessage("Corrige primero la sintaxis JSON.");
    }
  };
  const numberField = (label: string, path: string[]) => {
    let value = data;
    for (const k of path) value = value?.[k];
    return (
      <label key={path.join(".")}>
        {label}
        <input
          type="number"
          value={value ?? ""}
          onChange={(e) =>
            setField(
              path,
              e.target.value === "" ? null : Number(e.target.value),
            )
          }
        />
      </label>
    );
  };
  const result = (a: number, b: number) =>
    Number.isFinite(a / b) && b > 0 && a > 0 ? (a / b).toFixed(4) : "—";
  const run = async (f: () => Promise<void>) => {
    setBusy(true);
    try {
      await f();
      setMessage(
        "Operación completada. La posición, cuando esté disponible, es reportada por el firmware.",
      );
    } catch (e) {
      setMessage((e as Error).message);
    } finally {
      setBusy(false);
      setVersion((v) => v + 1);
    }
  };
  const status = session?.physicalStatus;
  void version;
  const reviewKey = JSON.stringify([source, status?.pose]);
  const download = (bytes: BlobPart, name: string) => {
    const url = URL.createObjectURL(
      new Blob([bytes], { type: "application/json" }),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    a.click();
    URL.revokeObjectURL(url);
  };
  return (
    <div className="panel-body">
      <div className="task-title">
        Calibración y operación física <span>SUPERVISADA</span>
      </div>
      <p>
        El perfil es evidencia del operador; el hash comprueba coincidencia de
        bytes, no autentica el equipo. No mueve ni configura firmware al
        guardar.
      </p>
      <details>
        <summary>Asistente de calibración: mediciones y revisión</summary>
        <ol>
          <li>
            Con energía desconectada verifica alimentación, cableado, corriente
            y Vref de cada DRV8825, finales de carrera y parada física.
            Documenta la evidencia.
          </li>
          <li>
            Mide recorridos y geometría. Correa: pasos/mm = pasos/vuelta ×
            micropasos / (paso de correa × dientes). Husillo: pasos/mm =
            pasos/vuelta × micropasos / avance por vuelta. Contrasta
            desplazamiento ordenado y medido: pasos corregidos = pasos actuales
            × distancia ordenada / distancia medida.
          </li>
          <li>
            Para cada eje anota dirección, inversión, lógica de final,
            recorrido, pasos/mm, velocidades máximas y aceleración; anota
            velocidad de homing en mm/min.
          </li>
          <li>
            Mide origen de trabajo, altura de contacto y altura segura, offsets
            de imán y sensor; anota operador, fecha y evidencia. Los ajustes de
            trabajo son datos del host.
          </li>
          <li>
            Completa el JSON, expórtalo y úsalo para construir el firmware;
            después importa exactamente ese mismo archivo y revisa los datos
            antes de autorizar cada sesión.
          </li>
        </ol>
        <label>
          Eje{" "}
          <select
            value={selectedAxis}
            onChange={(e) => selectAxis(e.target.value as keyof Vec)}
          >
            {["x", "y", "z"].map((k) => (
              <option key={k}>{k}</option>
            ))}
          </select>
        </label>
        <div className="settings">
          {[
            ["Recorrido mm", "travel_mm"],
            ["Pasos/mm", "steps_per_mm"],
            ["Velocidad máxima mm/s", "max_feed_mm_s"],
            ["Aceleración mm/s²", "max_accel_mm_s2"],
          ].map(([label, k]) =>
            numberField(label, ["calibration", "axes", selectedAxis, k]),
          )}
          {numberField("Homing mm/min", [
            "calibration",
            "homing_feed_mm_min",
            selectedAxis,
          ])}
          {["home_direction", "invert_direction", "endstop_inverting"].map(
            (k) => (
              <label key={k}>
                {k}
                <select
                  value={String(
                    data?.calibration?.axes?.[selectedAxis]?.[k] ?? "",
                  )}
                  onChange={(e) =>
                    setField(
                      ["calibration", "axes", selectedAxis, k],
                      e.target.value === ""
                        ? null
                        : k === "home_direction"
                          ? Number(e.target.value)
                          : e.target.value === "true",
                    )
                  }
                >
                  <option value="">Sin medir</option>
                  {(k === "home_direction"
                    ? ["-1", "1"]
                    : ["false", "true"]
                  ).map((v) => (
                    <option key={v} value={v}>
                      {v}
                    </option>
                  ))}
                </select>
              </label>
            ),
          )}
        </div>
        <div className="section-label">GEOMETRÍA Y CONTRASTE</div>
        <div className="settings">
          {[
            ["steps", "Pasos/vuelta"],
            ["micro", "Micropasos"],
            ["pitch", "Paso correa mm"],
            ["teeth", "Dientes polea"],
            ["lead", "Avance husillo mm/vuelta"],
            ["current", "Pasos/mm actuales"],
            ["ordered", "Distancia ordenada mm"],
            ["measured", "Distancia medida mm"],
          ].map(([key, label]) => (
            <label key={key}>
              {label}
              <input
                type="number"
                value={calc[key as keyof typeof calc]}
                onChange={(e) => setCalc({ ...calc, [key]: e.target.value })}
              />
            </label>
          ))}
        </div>
        <p>
          Correa: {result(+calc.steps * +calc.micro, +calc.pitch * +calc.teeth)}{" "}
          pasos/mm · Husillo: {result(+calc.steps * +calc.micro, +calc.lead)}{" "}
          pasos/mm · Corregidos:{" "}
          {result(+calc.current * +calc.ordered, +calc.measured)} pasos/mm.
          Registra el valor revisado en el eje.
        </p>
        <div className="section-label">TRABAJO Y EVIDENCIA</div>
        <div className="settings">
          {["x", "y", "z"].flatMap((k) =>
            ["origin_mm", "magnet_offset_mm", "sensor_offset_mm"].map((group) =>
              numberField(`${group} ${k}`, ["calibration", "work", group, k]),
            ),
          )}
          {numberField("Contacto Z mm", [
            "calibration",
            "work",
            "pen_contact_z_mm",
          ])}
          {numberField("Altura segura Z mm", [
            "calibration",
            "work",
            "safe_z_mm",
          ])}
          {["operator", "date", "evidence"].map((k) => (
            <label key={k}>
              {k}
              <input
                value={data?.review?.[k] ?? ""}
                onChange={(e) => setField(["review", k], e.target.value)}
              />
            </label>
          ))}
        </div>
        <label>
          Manifiesto editable
          <textarea
            aria-label="Manifiesto de calibración"
            rows={16}
            style={{ width: "100%" }}
            value={draft}
            onChange={(e) => {
              session?.disarm();
              setDraft(e.target.value);
              setLoaded(null);
              setReviewed(false);
            }}
          />
        </label>
        <button onClick={() => download(draft, "calibracion.json")}>
          Exportar JSON
        </button>
      </details>
      <label>
        Importar JSON exacto{" "}
        <input
          type="file"
          accept=".json,application/json"
          onChange={(e) => {
            const f = e.target.files?.[0];
            session?.disarm();
            setLoaded(null);
            setReviewed(false);
            if (f)
              void f
                .arrayBuffer()
                .then((b) => readProfile(new Uint8Array(b)))
                .then((v) => {
                  setLoaded(v);
                  setDraft(new TextDecoder().decode(v.bytes));
                  setMessage(
                    "Perfil validado; revisa el contenido y confirma.",
                  );
                })
                .catch((err) => setMessage((err as Error).message));
          }}
        />
      </label>
      {loaded && (
        <>
          <p>SHA-256: {loaded.hash}</p>
          <label>
            <input
              type="checkbox"
              checked={reviewed}
              onChange={(e) => {
                if (!e.target.checked) session?.disarm();
                setReviewed(e.target.checked);
              }}
            />{" "}
            He revisado las mediciones, configuración, evidencia y condiciones
            de seguridad para esta sesión.
          </label>
        </>
      )}
      <p>
        {session
          ? `MATHBOT: ${status?.designated ? "identificado" : "no identificado"} · M790 movimiento: ${status?.motion ? "1" : "0 o no disponible"} · parada: ${status?.emergency ? "disponible" : "no disponible"} · AUX no disponible · ${status?.armed ? "autorizado" : "diagnóstico"}`
          : "Conecta USB para diagnóstico. AUX no disponible."}
      </p>
      <p>
        Posición reportada por el firmware (no medida independiente):{" "}
        {status?.pose
          ? `X ${status.pose.x} Y ${status.pose.y} Z ${status.pose.z}`
          : "desconocida; requiere homing"}
      </p>
      <div className="actions">
        <button
          disabled={!session || !loaded || !reviewed || busy}
          onClick={() =>
            void run(async () => {
              await session!.authorize(loaded!.bytes, reviewed);
            })
          }
        >
          Autorizar sesión
        </button>
        <button
          disabled={!status?.armed || busy}
          onClick={() => void run(() => session!.home())}
        >
          Homing XYZ supervisado
        </button>
        <button
          disabled={!session || busy}
          onClick={() => {
            setBusy(true);
            void session!
              .endstops()
              .then(setMessage)
              .catch((e) => setMessage(e.message))
              .finally(() => setBusy(false));
          }}
        >
          Consultar finales M119
        </button>
        <button disabled={!session} onClick={onStop}>
          Parada de emergencia
        </button>
      </div>
      <p>
        Comprueba que la zona esté despejada y supervisa cada movimiento. Al
        perder USB un movimiento aceptado puede continuar. Usa la parada física.
      </p>
      <div className="settings">
        {(["x", "y", "z"] as const).map((k) => (
          <label key={k}>
            {k.toUpperCase()} máquina (mm)
            <input
              type="number"
              value={target[k]}
              onChange={(e) =>
                setTarget({ ...target, [k]: Number(e.target.value) })
              }
            />
          </label>
        ))}
        <label>
          Avance (mm/min)
          <input
            type="number"
            value={feed}
            onChange={(e) => setFeed(Number(e.target.value))}
          />
        </label>
        <label>
          Paso jog (mm)
          <input
            type="number"
            value={step}
            onChange={(e) => setStep(Number(e.target.value))}
          />
        </label>
      </div>
      <div className="actions">
        <button
          disabled={!status?.pose || busy}
          onClick={() => void run(() => session!.move(target, feed))}
        >
          Mover absoluto
        </button>
        {(["x", "y", "z"] as const).flatMap((k) =>
          [-1, 1].map((sign) => (
            <button
              key={k + sign}
              disabled={!status?.pose || busy}
              onClick={() =>
                void run(() =>
                  session!.move(
                    {
                      ...session!.physicalStatus.pose!,
                      [k]: session!.physicalStatus.pose![k] + sign * step,
                    },
                    feed,
                  ),
                )
              }
            >
              {k.toUpperCase()}
              {sign < 0 ? "−" : "+"}
            </button>
          )),
        )}
      </div>
      <label>
        <input
          type="checkbox"
          checked={programReview === reviewKey}
          onChange={(e) => setProgramReview(e.target.checked ? reviewKey : "")}
        />{" "}
        He revisado este programa, la posición inicial y que la trayectoria esté
        despejada.
      </label>
      <button
        disabled={
          !status?.pose || busy || !source || programReview !== reviewKey
        }
        onClick={() => {
          setProgramReview("");
          void run(() =>
            session!.programSegment(source, true, (done, total) =>
              setMessage(`Segmentos confirmados: ${done}/${total}`),
            ),
          );
        }}
      >
        Ejecutar programa supervisado
      </button>
      <p>
        Se confirma cada segmento antes del siguiente; G-code se interpreta y
        normaliza. La referencia MATLAB usa alturas simuladas y no se admite
        directamente. Los programas largos pueden ser lentos. Auxiliares
        bloqueados en el firmware entregado.
      </p>
      {message && <p className="message">{message}</p>}
    </div>
  );
}
