import { useState } from "react";
import { measuredPulsesPerMm } from "./core/dashboard-calibration";

export default function CalibrationPanel() {
  const [axis, setAxis] = useState("X");
  const [pulses, setPulses] = useState("");
  const [distance, setDistance] = useState("");
  const [notes, setNotes] = useState("");
  let proposal: number | undefined;
  try {
    proposal = measuredPulsesPerMm(Number(pulses), Number(distance));
  } catch {
    /* wait for valid measurements */
  }
  const download = () => {
    if (proposal === undefined) return;
    const data = {
      axis,
      firmwarePulsesPerMm: axis === "Z" ? 2000 : 200,
      pulses: Number(pulses),
      measuredDistanceMm: Number(distance),
      proposedPulsesPerMm: proposal,
      notes,
    };
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }),
    );
    const link = document.createElement("a");
    link.href = url;
    link.download = "medicion-calibracion.json";
    link.click();
    URL.revokeObjectURL(url);
  };
  return (
    <details>
      <summary>Medición experimental de calibración</summary>
      <p>
        Constantes compiladas vigentes: X=200, Y=200, Z=2000 pulsos/mm. La
        propuesta es un registro local y no modifica el Arduino.
      </p>
      <div className="settings">
        <label>
          Eje{" "}
          <select value={axis} onChange={(e) => setAxis(e.target.value)}>
            <option>X</option>
            <option>Y</option>
            <option>Z</option>
          </select>
        </label>
        <label>
          Pulsos enviados
          <input
            type="number"
            value={pulses}
            onChange={(e) => setPulses(e.target.value)}
          />
        </label>
        <label>
          Distancia medida mm
          <input
            type="number"
            value={distance}
            onChange={(e) => setDistance(e.target.value)}
          />
        </label>
      </div>
      <label>
        Notas: sentido, recorrido, errores, offsets, altura segura y evidencia
        <textarea value={notes} onChange={(e) => setNotes(e.target.value)} />
      </label>
      <p>
        Propuesta:{" "}
        {proposal === undefined
          ? "sin datos válidos"
          : `${proposal.toFixed(4)} pulsos/mm`}
      </p>
      <button disabled={proposal === undefined} onClick={download}>
        Exportar medición JSON
      </button>
      <p>
        Una recalibración física requiere revisar la constante STEPS_PER_MM en
        una revisión separada del firmware y validarla; no se carga
        automáticamente.
      </p>
    </details>
  );
}
