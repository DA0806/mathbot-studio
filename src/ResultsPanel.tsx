import { useState } from "react";
import {
  analyzeMeasurements,
  parseMeasurementCsv,
} from "./core/dashboard-results";

export default function ResultsPanel() {
  const [text, setText] = useState("");
  const [message, setMessage] = useState("");
  const [eventType, setEventType] = useState("detección");
  const [eventNote, setEventNote] = useState("");
  const [events, setEvents] = useState<
    { type: string; note: string; recordedAt: string }[]
  >([]);
  const [result, setResult] = useState<ReturnType<
    typeof analyzeMeasurements
  > | null>(null);
  const load = (input: string) => {
    setText(input);
    setResult(null);
    setMessage("");
  };
  const analyze = () => {
    try {
      setResult(analyzeMeasurements(parseMeasurementCsv(text)));
      setMessage("");
    } catch (e) {
      setResult(null);
      setMessage((e as Error).message);
    }
  };
  const exportCsv = () => {
    if (!result) return;
    const csv = [
      "time_ms,target_x,target_y,target_z,measured_x,measured_y,measured_z,abs_x,abs_y,abs_z,error_spatial",
      ...result.samples.map((s) =>
        [
          s.timeMs,
          s.target.x,
          s.target.y,
          s.target.z,
          s.measured.x,
          s.measured.y,
          s.measured.z,
          s.absoluteError.x,
          s.absoluteError.y,
          s.absoluteError.z,
          s.spatialError,
        ].join(","),
      ),
    ].join("\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "resultados-medidos.csv";
    link.click();
    URL.revokeObjectURL(url);
  };
  const bounds = result?.samples.reduce(
    (b, sample) => ({
      minX: Math.min(b.minX, sample.target.x, sample.measured.x),
      maxX: Math.max(b.maxX, sample.target.x, sample.measured.x),
      minY: Math.min(b.minY, sample.target.y, sample.measured.y),
      maxY: Math.max(b.maxY, sample.target.y, sample.measured.y),
    }),
    { minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity },
  );
  return (
    <div className="panel-body">
      <div className="task-title">
        Resultados experimentales <span>DATOS EXTERNOS</span>
      </div>
      <p>
        Importa pares de referencia y medición externa con tiempo en
        milisegundos. La posición estimada del firmware no es una medición
        independiente.
      </p>
      <p>
        CSV: time_ms,target_x,target_y,target_z,measured_x,measured_y,measured_z
      </p>
      <label>
        Archivo de mediciones{" "}
        <input
          type="file"
          accept=".csv,text/csv"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) void file.text().then(load);
          }}
        />
      </label>
      <label>
        Datos CSV
        <textarea
          rows={8}
          value={text}
          onChange={(e) => load(e.target.value)}
        />
      </label>
      <button onClick={analyze}>Analizar mediciones</button>
      <details>
        <summary>Registro de detección y transporte</summary>
        <p>
          Registra observaciones externas y evidencia; estos datos no se
          infieren del sensor ni de las órdenes.
        </p>
        <label>
          Tipo{" "}
          <select
            value={eventType}
            onChange={(e) => setEventType(e.target.value)}
          >
            <option>detección</option>
            <option>transporte</option>
          </select>
        </label>
        <label>
          Observación y evidencia{" "}
          <textarea
            value={eventNote}
            onChange={(e) => setEventNote(e.target.value)}
          />
        </label>
        <button
          disabled={!eventNote.trim()}
          onClick={() => {
            setEvents([
              ...events,
              {
                type: eventType,
                note: eventNote.trim(),
                recordedAt: new Date().toISOString(),
              },
            ]);
            setEventNote("");
          }}
        >
          Añadir registro
        </button>
        <ul>
          {events.map((event, i) => (
            <li key={i}>
              {event.recordedAt} · {event.type}: {event.note}
            </li>
          ))}
        </ul>
        <button
          disabled={!events.length}
          onClick={() => {
            const url = URL.createObjectURL(
              new Blob([JSON.stringify(events, null, 2)], {
                type: "application/json",
              }),
            );
            const link = document.createElement("a");
            link.href = url;
            link.download = "observaciones-fisicas.json";
            link.click();
            URL.revokeObjectURL(url);
          }}
        >
          Exportar observaciones JSON
        </button>
      </details>
      {message && <p className="message">{message}</p>}
      {result && (
        <>
          <p>
            {result.samples.length} muestras · RMSE espacial{" "}
            {result.rmse.toFixed(3)} mm · error máximo{" "}
            {result.maxError.toFixed(3)} mm · longitud medida{" "}
            {result.measuredLength.toFixed(3)} mm · duración {result.durationMs}{" "}
            ms
          </p>
          <svg
            viewBox="0 0 400 100"
            role="img"
            aria-label="Error espacial por muestra"
          >
            <polyline
              fill="none"
              stroke="#a8e466"
              strokeWidth="2"
              points={result.samples
                .map(
                  (s, i) =>
                    `${(i * 400) / Math.max(1, result.samples.length - 1)},${100 - (95 * s.spatialError) / (result.maxError || 1)}`,
                )
                .join(" ")}
            />
          </svg>
          {bounds && (
            <>
              <p>
                Trayectorias XY: verde discontinuo objetivo; blanco medición
                externa.
              </p>
              <svg
                role="img"
                aria-label="Trayectoria objetivo y medida en XY"
                viewBox={`${bounds.minX - 1} ${bounds.minY - 1} ${Math.max(2, bounds.maxX - bounds.minX + 2)} ${Math.max(2, bounds.maxY - bounds.minY + 2)}`}
              >
                <polyline
                  fill="none"
                  stroke="#a8e466"
                  strokeDasharray="2 1"
                  strokeWidth="0.5"
                  points={result.samples
                    .map((s) => `${s.target.x},${s.target.y}`)
                    .join(" ")}
                />
                <polyline
                  fill="none"
                  stroke="white"
                  strokeWidth="0.5"
                  points={result.samples
                    .map((s) => `${s.measured.x},${s.measured.y}`)
                    .join(" ")}
                />
              </svg>
            </>
          )}
          <button onClick={exportCsv}>Exportar resultados CSV</button>
        </>
      )}
    </div>
  );
}
