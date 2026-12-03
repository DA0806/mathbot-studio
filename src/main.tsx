import React, { useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  Activity,
  Box,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Download,
  FolderOpen,
  Home,
  Plug,
  Power,
  Square,
  TriangleAlert,
} from "lucide-react";
import "@fontsource/barlow";
import "@fontsource/barlow-condensed/600.css";
import "@fontsource/ibm-plex-mono";
import "./style.css";
import { useMachine } from "./store";
import { toGcode, generate } from "./core/trajectory";
import { WebSerialTransport } from "./core/serial";
import { MarlinDiagnostic } from "./core/marlin";
import type { Vec } from "./core/motion";
import View3D from "./View3D";
import PhysicalPanel from "./PhysicalPanel";
import DashboardPanel from "./DashboardPanel";
import { DashboardDiagnostic } from "./core/dashboard-diagnostic";
import ResultsPanel from "./ResultsPanel";
import { DashboardSimulator } from "./core/dashboard-simulator";
function App() {
  const s = useMachine();
  const [target, setTarget] = useState<Vec>({ x: 0, y: 0, z: 0 });
  const [official, setOfficial] = useState(false);
  const [profileName, setProfileName] = useState("Mi perfil");
  const [savedSource, setSavedSource] = useState(
    () => localStorage.getItem("mathbot-saved-trajectory") || "",
  );
  const [light, setLight] = useState(
    () => localStorage.getItem("mathbot-theme") === "light",
  );
  const [domain, D] = useState({
    a: 0,
    b: 6.283,
    count: 300,
    scale: 1,
    x: 130,
    y: 153,
    z: 0,
  });
  const [tab, T] = useState("control"),
    [view, V] = useState<"2D" | "3D">("2D"),
    [ortho, O] = useState(false),
    [source, S] = useState(""),
    [expr, E] = useState(["20*cos(t)", "20*sin(t)", "0"]),
    [msg, M] = useState(""),
    [connected, C] = useState(false),
    [firmware, F] = useState(""),
    [active, A] = useState(0);
  const file = useRef<HTMLInputElement>(null);
  const serial = useRef<MarlinDiagnostic | null>(null);
  const dashboard = useRef<DashboardDiagnostic | null>(null);
  const [protocol, setProtocol] = useState<"dashboard" | "virtual" | "marlin">(
    "dashboard",
  );
  const [, refreshDashboard] = useState(0);
  const usbBusy = useRef(false);
  const [usbTransition, setUsbTransition] = useState(false);
  const download = (name: string, text: string) => {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([text], { type: "text/plain" }));
    a.download = name;
    a.click();
    URL.revokeObjectURL(a.href);
  };
  const connect = async () => {
    if (usbBusy.current) return;
    if (
      dashboard.current &&
      !dashboard.current.linkLost &&
      (dashboard.current.isActing ||
        dashboard.current.hardwareBusy ||
        dashboard.current.mayBeMagnetOn)
    ) {
      M(
        "Movimiento o imán posiblemente activos. Confirma STATUS y apaga M5 o usa PARADA antes de desconectar.",
      );
      return;
    }
    if (serial.current?.physicalStatus.busy) {
      M(
        "Operación física en curso. Usa PARADA para interrumpirla antes de desconectar.",
      );
      s.log(
        "AVISO · Operación física en curso; usa PARADA antes de desconectar.",
      );
      return;
    }
    if (s.status !== "idle") {
      M("Espera o recupera la operación antes de cambiar de conexión");
      return;
    }
    usbBusy.current = true;
    setUsbTransition(true);
    let adapter: MarlinDiagnostic | null = null;
    try {
      if (dashboard.current) {
        const lost = dashboard.current.linkLost;
        await dashboard.current.close();
        dashboard.current = null;
        C(false);
        F("");
        s.set({ mode: "simulation", referenced: false, program: null });
        if (lost)
          M(
            "Se perdió USB: el robot podría seguir activo. Inspecciona y asegura el equipo antes de rearmar.",
          );
        return;
      }
      if (serial.current) {
        adapter = serial.current;
        await adapter.close();
        if (serial.current === adapter) serial.current = null;
        C(false);
        F("");
        s.set({ mode: "simulation", referenced: false, program: null });
        return;
      }
      if (protocol !== "virtual" && !("serial" in navigator))
        throw Error("Web Serial requiere Chrome o Edge en localhost");
      const transport =
        protocol === "virtual"
          ? new DashboardSimulator()
          : new WebSerialTransport(await navigator.serial.requestPort());
      if (protocol !== "marlin") {
        const instance = new DashboardDiagnostic(transport, s.log, () =>
          refreshDashboard((v) => v + 1),
        );
        dashboard.current = instance;
        s.set({ mode: "diagnostic", referenced: false, program: null });
        await instance.open();
        C(true);
        return;
      }
      const instance = new MarlinDiagnostic(transport, s.log, (reason) => {
        if (serial.current !== instance) return;
        void instance.close().catch(() => {});
        serial.current = null;
        C(false);
        F("");
        s.stop();
        s.set({ mode: "simulation" });
        s.log("ERROR · " + reason);
      });
      adapter = instance;
      serial.current = instance;
      s.set({ mode: "diagnostic", referenced: false, program: null });
      C(true);
      const identity = await instance.open(s.baud);
      if (serial.current !== instance) return;
      F(identity);
      s.log(
        identity
          ? "Identificación recibida; movimiento bloqueado"
          : "Firmware no identificado; diagnóstico limitado",
      );
    } catch (e) {
      M((e as Error).message);
      if (dashboard.current) {
        await dashboard.current.close().catch(() => {});
        dashboard.current = null;
      }
      if (adapter && serial.current === adapter) {
        await adapter.close().catch(() => {});
        serial.current = null;
      }
      C(false);
      F("");
      s.set({ mode: "simulation", referenced: false });
    } finally {
      usbBusy.current = false;
      setUsbTransition(false);
    }
  };
  const query = async (cmd: string) => {
    if (
      usbBusy.current ||
      !serial.current ||
      !/FIRMWARE_NAME:.*MARLIN/i.test(firmware)
    )
      return;
    const adapter = serial.current;
    usbBusy.current = true;
    setUsbTransition(true);
    try {
      if (cmd === "M114") await adapter.position();
      else if (cmd === "M119") await adapter.endstops();
    } catch (e) {
      if (serial.current !== adapter) return;
      s.log("ERROR · " + (e as Error).message);
      s.stop();
      await adapter.close().catch(() => {});
      serial.current = null;
      C(false);
      F("");
      s.set({ mode: "simulation" });
    } finally {
      usbBusy.current = false;
      setUsbTransition(false);
    }
  };
  const importText = (text: string) => {
    setOfficial(text.startsWith("; REFERENCIA MATLAB:"));
    S(text);
    s.load(text);
    T("programa");
  };
  const read = (f?: File) => {
    if (f) void f.text().then(importText);
  };
  const generatePreset = async (kind: string) => {
    try {
      let paths: Vec[][];
      if (kind === "original") {
        const csv = await (await fetch("/examples/reference_xyz.csv")).text();
        const rows = csv.trim().split(/\r?\n/).slice(1);
        const points = rows.map((row) => {
          const c = row.split(",");
          return { x: +c[1], y: +c[2], z: +c[3] };
        });
        importText(
          "; REFERENCIA MATLAB: iniciar en X75 Y75 Z30 tras acceso seguro verificado\n" +
            toGcode([points], s.feed),
        );
        setOfficial(true);
        M(
          "Referencia MATLAB optimizada: exige inicio seguro en (75,75,30); solo simulación.",
        );
        return;
      } else if (kind === "cuadrado")
        paths = [
          [
            { x: 80, y: 80, z: 0 },
            { x: 180, y: 80, z: 0 },
            { x: 180, y: 180, z: 0 },
            { x: 80, y: 180, z: 0 },
            { x: 80, y: 80, z: 0 },
          ],
        ];
      else {
        const presets: Record<string, [string, string, string]> = {
          circunferencia: ["cos(t)", "sin(t)", "0"],
          espiral: ["t*cos(t)/6", "t*sin(t)/6", "0"],
          rosa: ["cos(3*t)*cos(t)", "cos(3*t)*sin(t)", "0"],
          helice: ["cos(t)", "sin(t)", "t/6"],
          personalizada: expr as [string, string, string],
        };
        paths = [
          generate(
            presets[kind],
            domain.a,
            domain.b,
            domain.count,
            kind === "personalizada" ? domain.scale : 50,
            { x: domain.x, y: domain.y, z: domain.z },
          ),
        ];
      }
      importText(toGcode(paths, s.feed));
      M("Trayectoria generada y validada desde la posición actual");
    } catch (e) {
      M((e as Error).message);
    }
  };
  const segments = s.program?.segments ?? [],
    path = segments.length
      ? [segments[0].from, ...segments.map((v) => v.to)]
          .map((p) => `${p.x},${305 - p.y}`)
          .join(" ")
      : "";
  const pct = Math.round(s.progress * 100);
  return (
    <div className={"app" + (light ? " light" : "")}>
      <header>
        <div className="brand">
          <span className="brandmark">
            M<span>·</span>
          </span>
          <div>
            <strong>MATHBOT</strong>
            <small>STUDIO / CONTROL DE MISIÓN</small>
          </div>
        </div>
        <div className="top-status">
          <i className={connected ? "amber" : "green"} />
          <div>
            <b>
              {dashboard.current?.linkLost
                ? "ENLACE USB PERDIDO"
                : dashboard.current?.isFailed
                  ? "SESIÓN INVALIDADA"
                  : connected && protocol === "virtual"
                    ? "DASHBOARD VIRTUAL"
                    : connected
                      ? "DIAGNÓSTICO USB"
                      : "SIMULACIÓN ACTIVA"}
            </b>
            <small>
              {connected
                ? "Revisa el panel de equipo físico"
                : "Controlador virtual · sin hardware"}
            </small>
          </div>
        </div>
        <div className="serial">
          <label>
            PROTOCOLO{" "}
            <select
              value={protocol}
              disabled={connected || usbTransition}
              onChange={(e) =>
                setProtocol(
                  e.target.value as "dashboard" | "virtual" | "marlin",
                )
              }
            >
              <option value="dashboard">Dashboard v3</option>
              <option value="virtual">Dashboard virtual</option>
              <option value="marlin">Marlin histórico</option>
            </select>
          </label>
          <label>
            BAUD{" "}
            <select
              value={protocol !== "marlin" ? 115200 : s.baud}
              disabled={connected || protocol !== "marlin"}
              onChange={(e) => s.set({ baud: +e.target.value })}
            >
              {[9600, 57600, 115200, 250000].map((n) => (
                <option key={n}>{n}</option>
              ))}
            </select>
          </label>
          <button disabled={usbTransition} onClick={() => void connect()}>
            <Plug size={15} />
            {connected ? "Desconectar" : "Conectar USB"}
          </button>
        </div>
        <button
          className="stop"
          onClick={() => {
            s.stop();
            if (dashboard.current)
              void dashboard.current
                .emergency()
                .catch((e) => s.log("ERROR · " + e.message));
            if (serial.current)
              void serial.current
                .emergency()
                .catch((e) => s.log("ERROR · " + e.message));
          }}
        >
          <Square size={15} fill="currentColor" /> PARADA
        </button>
      </header>
      <nav className="nav">
        <span className="nav-label">ESPACIO DE TRABAJO</span>
        {[
          ["control", "Control"],
          ["programa", "Programa"],
          ["trayectorias", "Trayectorias"],
          ["fisica", "Física"],
          ["real", "Equipo físico"],
          ["resultados", "Resultados"],
          ["ajustes", "Ajustes"],
        ].map(([id, label]) => (
          <button
            className={tab === id ? "active" : ""}
            aria-current={tab === id ? "page" : undefined}
            onClick={() => T(id)}
            key={id}
          >
            {label}
          </button>
        ))}
        <span className="nav-right">
          ROOT 2 <b> / </b> XYZ
        </span>
      </nav>
      <main>
        <aside className="panel left">
          <div className="panel-title">
            <span>01 / CONTROL MANUAL</span>
            <Activity size={15} />
          </div>
          <div className="section-label">
            DESPLAZAMIENTO <span>MM</span>
          </div>
          <div className="jog">
            <button onClick={() => s.jog("y", s.step)} aria-label="Y positivo">
              <ChevronUp />
              Y+
            </button>
            <div>
              <button
                onClick={() => s.jog("x", -s.step)}
                aria-label="X negativo"
              >
                <ChevronLeft />
                X−
              </button>
              <div className="jog-center">XY</div>
              <button
                onClick={() => s.jog("x", s.step)}
                aria-label="X positivo"
              >
                X+
                <ChevronRight />
              </button>
            </div>
            <button onClick={() => s.jog("y", -s.step)} aria-label="Y negativo">
              <ChevronDown />
              Y−
            </button>
          </div>
          <div className="zrow">
            <span>EJE Z</span>
            <button aria-label="Z negativo" onClick={() => s.jog("z", -s.step)}>
              −
            </button>
            <button aria-label="Z positivo" onClick={() => s.jog("z", s.step)}>
              +
            </button>
          </div>
          <div className="section-label">
            INCREMENTO <span>MM</span>
          </div>
          <div className="steps">
            {[0.1, 1, 5, 10].map((n) => (
              <button
                className={s.step === n ? "selected" : ""}
                aria-pressed={s.step === n}
                onClick={() => s.set({ step: n })}
                key={n}
              >
                {n}
              </button>
            ))}
          </div>
          <label className="field">
            VELOCIDAD <span>mm/min</span>
            <input
              type="number"
              value={s.feed}
              min="1"
              max={s.maxFeed}
              onChange={(e) => s.set({ feed: +e.target.value })}
            />
          </label>
          <button className="wide" onClick={() => s.home()}>
            <Home size={15} /> Referenciar XYZ
          </button>
          <div className="section-label">
            IR A COORDENADA DE MÁQUINA <span>MM</span>
          </div>
          <div className="settings">
            {(["x", "y", "z"] as const).map((k) => (
              <label key={k}>
                {k.toUpperCase()}
                <input
                  aria-label={"Destino " + k.toUpperCase()}
                  type="number"
                  value={target[k]}
                  onChange={(e) =>
                    setTarget({ ...target, [k]: +e.target.value })
                  }
                />
              </label>
            ))}
          </div>
          <button className="wide" onClick={() => s.moveTo(target)}>
            Mover a XYZ virtual
          </button>
          <div className="axis-home">
            {(["x", "y", "z"] as const).map((k) => (
              <button key={k} onClick={() => s.home(k)}>
                Home {k.toUpperCase()}
              </button>
            ))}
          </div>
          <button
            className="wide subtle"
            onClick={() => {
              if (
                s.status === "idle" &&
                s.referenced &&
                s.mode === "simulation"
              ) {
                s.set({ origin: { ...s.position } });
                s.log("SIM · Origen de trabajo establecido");
              }
            }}
          >
            Establecer origen de trabajo
          </button>
          <p className="note">
            La referencia y límites son virtuales. No representan calibración
            física.
          </p>
        </aside>
        <section className="workspace">
          <div className="workspace-head">
            <div>
              <div className="eyebrow">MATHBOT / ESPACIO DE TRABAJO</div>
              <h1>
                {tab === "control"
                  ? "Vista de máquina"
                  : tab === "programa"
                    ? "Programa"
                    : tab === "trayectorias"
                      ? "Trayectorias"
                      : tab === "real"
                        ? "Equipo físico"
                        : tab === "resultados"
                          ? "Resultados experimentales"
                          : tab === "fisica"
                            ? "Módulo de física"
                            : "Configuración"}
              </h1>
            </div>
            <div className="view-switch">
              <button
                className={view === "2D" ? "selected" : ""}
                aria-pressed={view === "2D"}
                onClick={() => V("2D")}
              >
                2D
              </button>
              <button
                className={view === "3D" ? "selected" : ""}
                aria-pressed={view === "3D"}
                onClick={() => V("3D")}
              >
                3D
              </button>
            </div>
          </div>
          {tab === "control" ? (
            <>
              <div className="canvas-wrap">
                <div className="canvas-top">
                  <span>PLANO DE TRABAJO / XY</span>
                  <span>
                    REFERENCIA · {s.limits.x} × {s.limits.y} mm
                  </span>
                </div>
                {view === "2D" ? (
                  <svg
                    viewBox="-20 -20 371 345"
                    role="img"
                    aria-label="Plano de trabajo con posición y trayectoria"
                  >
                    <defs>
                      <pattern
                        id="grid"
                        width="25"
                        height="25"
                        patternUnits="userSpaceOnUse"
                      >
                        <path
                          d="M25 0H0V25"
                          fill="none"
                          stroke="#293632"
                          strokeWidth=".7"
                        />
                      </pattern>
                    </defs>
                    <rect
                      x="0"
                      y="0"
                      width="331"
                      height="305"
                      fill="url(#grid)"
                      stroke="#50615a"
                    />
                    <polyline
                      points={path}
                      fill="none"
                      stroke="#a8e466"
                      strokeWidth="1.2"
                    />
                    <circle
                      cx={s.position.x}
                      cy={305 - s.position.y}
                      r="5"
                      fill="#d7f998"
                    />
                    <path
                      d={`M${s.position.x - 9} ${305 - s.position.y}h18 M${s.position.x} ${296 - s.position.y}v18`}
                      stroke="#d7f998"
                      strokeWidth=".6"
                    />
                    <text x="0" y="320">
                      0
                    </text>
                    <text x="95" y="320">
                      100
                    </text>
                    <text x="195" y="320">
                      200
                    </text>
                    <text x="290" y="320">
                      X →
                    </text>
                    <text x="-18" y="205">
                      100
                    </text>
                    <text x="-18" y="105">
                      200
                    </text>
                    <text x="-12" y="12">
                      Y
                    </text>
                  </svg>
                ) : (
                  <div className="three">
                    <View3D
                      position={s.position}
                      segments={segments}
                      ortho={ortho}
                    />
                    <button className="camera" onClick={() => O(!ortho)}>
                      {ortho ? "Perspectiva" : "Ortográfica"}
                    </button>
                  </div>
                )}
                {!s.program && (
                  <button
                    className="preview-cta"
                    onClick={() => void generatePreset("original")}
                  >
                    Cargar tres pétalos · MATLAB
                  </button>
                )}
                <div className="canvas-bottom">
                  <span>
                    <i className="dot green" /> POSICIÓN SIMULADA
                  </span>
                  <span>
                    <i className="line-dot" /> TRAYECTORIA PROGRAMADA
                  </span>
                  <span>MM / VISTA {view}</span>
                </div>
              </div>
              <div className="canvas-caption">
                <span>
                  <b>01</b> / ÁREA DE TRABAJO
                </span>
                <span>
                  El modelo 3D es una representación, no una medición.
                </span>
              </div>
            </>
          ) : (
            <div className="task-panel">
              {tab === "programa" ? (
                <>
                  <div className="task-title">
                    Programa G-code <span>IMPORTAR / VALIDAR / EJECUTAR</span>
                  </div>
                  {official && (
                    <p className="message">
                      Referencia MATLAB: antes de exportar, sitúa la posición
                      virtual en X75 Y75 Z30. La aplicación no genera un acceso
                      físico seguro.
                    </p>
                  )}
                  <div
                    className="upload"
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={(e) => {
                      e.preventDefault();
                      read(e.dataTransfer.files[0]);
                    }}
                  >
                    <FolderOpen />
                    <b>Importar archivo G-code</b>
                    <small>Arrastra un archivo aquí o selecciónalo</small>
                    <button onClick={() => file.current?.click()}>
                      Seleccionar archivo
                    </button>
                    <input
                      hidden
                      ref={file}
                      type="file"
                      accept=".gcode,.nc,.txt"
                      onChange={(e) => read(e.target.files?.[0])}
                    />
                  </div>
                  <textarea
                    value={source}
                    onChange={(e) => S(e.target.value)}
                    placeholder="G21&#10;G90&#10;G1 X100 Y100 F600"
                  />
                  <div className="actions">
                    <button onClick={() => s.load(source)}>
                      Validar contenido
                    </button>
                    <button className="primary" onClick={() => void s.run()}>
                      Ejecutar simulación
                    </button>
                    <button
                      onClick={() =>
                        s.set({
                          status: s.status === "paused" ? "running" : "paused",
                        })
                      }
                      disabled={!["running", "paused"].includes(s.status)}
                    >
                      {s.status === "paused" ? "Continuar" : "Pausar"}
                    </button>
                    <button onClick={s.stop}>Cancelar</button>
                    <button
                      onClick={() =>
                        download(
                          "mathbot-registro.txt",
                          s.logs.map((l) => l.time + " " + l.text).join("\n"),
                        )
                      }
                    >
                      <Download size={14} /> Registro
                    </button>
                    <button
                      onClick={() => {
                        localStorage.setItem(
                          "mathbot-saved-trajectory",
                          source,
                        );
                        setSavedSource(source);
                      }}
                    >
                      Guardar trayectoria local
                    </button>
                    <button
                      disabled={!savedSource}
                      onClick={() => importText(savedSource)}
                    >
                      Cargar trayectoria guardada
                    </button>
                  </div>
                  <p className="note">
                    Comandos compatibles: G0/G1, G20/G21, G90/G91 y G92. Los
                    demás bloquean la ejecución.
                  </p>
                </>
              ) : tab === "trayectorias" ? (
                <>
                  <div className="task-title">
                    Generador paramétrico{" "}
                    <span>HERRAMIENTA COMPLEMENTARIA A MATLAB</span>
                  </div>
                  <div className="preset-grid">
                    {[
                      ["original", "Tres pétalos · Avance 2"],
                      ["circunferencia", "Circunferencia"],
                      ["espiral", "Espiral"],
                      ["rosa", "Rosa polar"],
                      ["cuadrado", "Cuadrado"],
                      ["helice", "Hélice 3D"],
                      ["personalizada", "Personalizada"],
                    ].map(([id, label]) => (
                      <button key={id} onClick={() => generatePreset(id)}>
                        {label} <span>↗</span>
                      </button>
                    ))}
                  </div>
                  <div className="settings">
                    {(
                      [
                        ["a", "t inicial"],
                        ["b", "t final"],
                        ["count", "Muestras"],
                        ["scale", "Escala personalizada"],
                        ["x", "Offset X"],
                        ["y", "Offset Y"],
                        ["z", "Offset Z"],
                      ] as const
                    ).map(([key, label]) => (
                      <label key={key}>
                        {label}
                        <input
                          type="number"
                          value={domain[key]}
                          onChange={(e) =>
                            D({ ...domain, [key]: +e.target.value })
                          }
                        />
                      </label>
                    ))}
                  </div>
                  <div className="expression">
                    {expr.map((e, i) => (
                      <label key={i}>
                        {["X(t)", "Y(t)", "Z(t)"][i]}
                        <input
                          value={e}
                          onChange={(ev) =>
                            E(
                              expr.map((v, j) =>
                                i === j ? ev.target.value : v,
                              ),
                            )
                          }
                        />
                      </label>
                    ))}
                  </div>
                  <div className="actions">
                    <button
                      onClick={() => {
                        if (
                          official &&
                          (s.position.x !== 75 ||
                            s.position.y !== 75 ||
                            s.position.z !== 30)
                        ) {
                          M(
                            "Para exportar la referencia, sitúa primero la posición virtual en X75 Y75 Z30.",
                          );
                          return;
                        }
                        download("trayectoria.gcode", source);
                      }}
                    >
                      Exportar G-code
                    </button>
                    <button
                      onClick={() =>
                        download(
                          "trayectoria.csv",
                          "x,y,z\n" +
                            segments
                              .map((v) => `${v.to.x},${v.to.y},${v.to.z}`)
                              .join("\n"),
                        )
                      }
                    >
                      Exportar CSV
                    </button>
                  </div>
                  <p className="note">
                    Referencia MATLAB optimizada: muestras originales, con
                    elevaciones Z. El primer movimiento parte de la posición
                    virtual actual; revisa el acceso seguro a (75,75,30).
                  </p>
                </>
              ) : tab === "real" ? (
                protocol !== "marlin" ? (
                  <DashboardPanel
                    session={dashboard.current}
                    source={source}
                    virtual={protocol === "virtual"}
                  />
                ) : (
                  <PhysicalPanel
                    session={serial.current}
                    source={source}
                    onStop={() => {
                      s.stop();
                      if (serial.current)
                        void serial.current
                          .emergency()
                          .catch((e) => s.log("ERROR · " + e.message));
                    }}
                  />
                )
              ) : tab === "resultados" ? (
                <ResultsPanel />
              ) : tab === "fisica" ? (
                <>
                  <div className="task-title">
                    Cabezal de física <span>SIMULACIÓN EXCLUSIVA</span>
                  </div>
                  <p>
                    Sensor inductivo y electroimán virtuales. Detectar metal no
                    garantiza que pueda levantarse.
                  </p>
                  <div className="physics">
                    <button
                      onClick={() => {
                        if (s.mode === "simulation" && s.status === "idle") {
                          s.set({ magnet: !s.magnet });
                          s.log(
                            "SIM · Electroimán " +
                              (!s.magnet ? "activado" : "desactivado"),
                          );
                        }
                      }}
                    >
                      <Power /> Electroimán {s.magnet ? "ENCENDIDO" : "APAGADO"}
                    </button>
                    <button
                      onClick={() => {
                        if (s.mode === "simulation") {
                          s.set({ sensor: !s.sensor });
                          s.log(
                            "SIM · Sensor " +
                              (!s.sensor ? "detecta metal" : "sin detección"),
                          );
                        }
                      }}
                    >
                      Sensor virtual: {s.sensor ? "METAL" : "LIBRE"}
                    </button>
                  </div>
                  <button className="wide" onClick={() => void s.physics()}>
                    Ejecutar secuencia virtual de nueve etapas
                  </button>
                  <p className="note">
                    La secuencia automática física permanece bloqueada hasta
                    verificar firmware, electrónica y contrato de capacidades.
                  </p>
                </>
              ) : (
                <>
                  <div className="task-title">
                    Perfil de referencia <span>NO CALIBRADO</span>
                  </div>
                  <div className="settings">
                    {(["x", "y", "z"] as const).map((k) => (
                      <label key={k}>
                        Límite {k.toUpperCase()} (mm)
                        <input
                          type="number"
                          min="1"
                          disabled={s.status !== "idle"}
                          value={s.limits[k]}
                          onChange={(e) =>
                            s.set({
                              limits: { ...s.limits, [k]: +e.target.value },
                              referenced: false,
                              program: null,
                            })
                          }
                        />
                      </label>
                    ))}
                    <label>
                      Velocidad máxima (mm/min)
                      <input
                        type="number"
                        min="1"
                        disabled={s.status !== "idle"}
                        value={s.maxFeed}
                        onChange={(e) =>
                          s.set({ maxFeed: +e.target.value, program: null })
                        }
                      />
                    </label>
                  </div>
                  <div className="section-label">
                    OFFSETS DE CABEZAL <span>DATOS EN MM</span>
                  </div>
                  <div className="settings">
                    {(["x", "y", "z"] as const).map((k) => (
                      <label key={k}>
                        Offset {k.toUpperCase()}
                        <input
                          type="number"
                          value={s.toolOffset[k]}
                          onChange={(e) =>
                            s.set({
                              toolOffset: {
                                ...s.toolOffset,
                                [k]: +e.target.value,
                              },
                            })
                          }
                        />
                      </label>
                    ))}
                  </div>
                  <p className="note">
                    Offsets guardados como datos; no se aplican como
                    compensación de movimiento.
                  </p>
                  <div className="section-label">PERFIL LOCAL</div>
                  <div className="actions">
                    <input
                      aria-label="Nombre del perfil"
                      value={profileName}
                      onChange={(e) => setProfileName(e.target.value)}
                    />
                    <button
                      onClick={() => {
                        localStorage.setItem(
                          "mathbot-profile-" + profileName,
                          JSON.stringify({
                            limits: s.limits,
                            maxFeed: s.maxFeed,
                            feed: s.feed,
                            step: s.step,
                            baud: s.baud,
                            toolOffset: s.toolOffset,
                          }),
                        );
                        M("Perfil guardado sin referencia.");
                      }}
                    >
                      Guardar perfil
                    </button>
                    <button
                      onClick={() => {
                        try {
                          if (s.status !== "idle")
                            throw Error("Espera a que termine la operación");
                          const raw = localStorage.getItem(
                            "mathbot-profile-" + profileName,
                          );
                          if (!raw) throw Error("Perfil no encontrado");
                          const p = JSON.parse(raw);
                          const values = [
                            p?.limits?.x,
                            p?.limits?.y,
                            p?.limits?.z,
                            p?.maxFeed,
                            p?.feed,
                            p?.step,
                            p?.baud,
                            p?.toolOffset?.x,
                            p?.toolOffset?.y,
                            p?.toolOffset?.z,
                          ];
                          if (
                            !values.every(
                              (v) =>
                                typeof v === "number" && Number.isFinite(v),
                            ) ||
                            values.slice(0, 7).some((v) => v <= 0) ||
                            p.feed > p.maxFeed
                          )
                            throw Error("Perfil inválido");
                          s.set({
                            limits: p.limits,
                            maxFeed: p.maxFeed,
                            feed: p.feed,
                            step: p.step,
                            baud: p.baud,
                            toolOffset: p.toolOffset,
                            referenced: false,
                            program: null,
                          });
                          M("Perfil cargado; referencia invalidada.");
                        } catch (e) {
                          M((e as Error).message);
                        }
                      }}
                    >
                      Cargar perfil
                    </button>
                    <button
                      onClick={() => {
                        localStorage.setItem(
                          "mathbot-theme",
                          light ? "dark" : "light",
                        );
                        setLight(!light);
                      }}
                    >
                      Tema {light ? "oscuro" : "claro"}
                    </button>
                  </div>
                  <p className="note">
                    Cambiar límites invalida la referencia y el programa. Los
                    valores no habilitan hardware.
                  </p>
                  {connected && protocol === "marlin" && (
                    <div className="actions">
                      <button
                        disabled={usbTransition}
                        onClick={() => void query("M114")}
                      >
                        Consultar posición M114
                      </button>
                      <button
                        disabled={usbTransition}
                        onClick={() => void query("M119")}
                      >
                        Consultar finales M119
                      </button>
                    </div>
                  )}
                  <p>
                    {protocol === "marlin"
                      ? firmware || "Firmware aún no identificado."
                      : dashboard.current?.identified
                        ? "Banner Dashboard v3 identificado."
                        : "Firmware aún no identificado."}
                  </p>
                </>
              )}
              {msg && <p className="message">{msg}</p>}
            </div>
          )}
        </section>
        <aside className="panel right">
          <div className="panel-title">
            <span>02 / TELEMETRÍA</span>
            <span className="live">● SIM</span>
          </div>
          <div className="section-label">
            POSICIÓN DE MÁQUINA <span>MM</span>
          </div>
          <div className="dro">
            {(["x", "y", "z"] as const).map((k) => (
              <div key={k}>
                <span>{k.toUpperCase()}</span>
                <b>{s.position[k].toFixed(2)}</b>
                <small>mm</small>
              </div>
            ))}
          </div>
          <p className="work-coord">
            TRABAJO &nbsp;{" "}
            {(["x", "y", "z"] as const)
              .map(
                (k) =>
                  `${k.toUpperCase()} ${(s.position[k] - s.origin[k]).toFixed(1)}`,
              )
              .join(" / ")}
          </p>
          <div className="telemetry">
            <div>
              <span>REFERENCIA</span>
              <b className={s.referenced ? "good" : "warn"}>
                {s.referenced ? "VIRTUAL" : "DESCONOCIDA"}
              </b>
            </div>
            <div>
              <span>FINALES DE CARRERA</span>
              <b>
                {connected
                  ? "SIN CONSULTAR"
                  : (["x", "y", "z"] as const)
                      .map(
                        (k) =>
                          k.toUpperCase() +
                          ":" +
                          (s.position[k] === 0 ? "ACT" : "LIBRE"),
                      )
                      .join(" ")}
              </b>
            </div>
            <div>
              <span>ELECTROIMÁN</span>
              <b>{s.magnet ? "SIM · ON" : "SIM · OFF"}</b>
            </div>
            <div>
              <span>SENSOR INDUCTIVO</span>
              <b>{s.sensor ? "SIM · METAL" : "SIM · LIBRE"}</b>
            </div>
          </div>
          <div className="section-label">
            PROGRAMA <span>{pct}%</span>
          </div>
          <div className="progress">
            <div style={{ width: pct + "%" }} />
          </div>
          <div className="program-stat">
            <span>
              {s.program ? `${segments.length} segmentos` : "Sin programa"}
            </span>
            <span>{s.program ? s.program.length.toFixed(1) + " mm" : "—"}</span>
          </div>
          <div className="state-box">
            <TriangleAlert size={17} />
            <div>
              <b>
                {s.status === "error"
                  ? "RECUPERACIÓN REQUERIDA"
                  : s.status === "running"
                    ? "EJECUTANDO SIMULACIÓN"
                    : "PERFIL DE REFERENCIA"}
              </b>
              <p>
                {s.status === "error"
                  ? "La parada invalida la referencia y el programa."
                  : "Consulta autorización y calibración en Equipo físico."}
              </p>
              {s.status === "error" && (
                <button onClick={s.recover}>Recuperar simulación</button>
              )}
            </div>
          </div>
        </aside>
      </main>
      <footer>
        <div className="console-head">
          <span>03 / CONSOLA DE EVENTOS</span>
          <span>REGISTRO LOCAL · {s.logs.length}</span>
        </div>
        <div className="console">
          {s.logs.length ? (
            s.logs.slice(-6).map((l, i) => (
              <div key={i}>
                <time>{l.time}</time> {l.text}
              </div>
            ))
          ) : (
            <div>
              <time>--:--:--</time> Sistema listo. Referencia la máquina virtual
              para comenzar.
            </div>
          )}
        </div>
        <div className="footer-line">
          <span>
            MATHBOT STUDIO <b> / </b> PROYECTO UNIVERSITARIO
          </span>
          <span>SIMULACIÓN LOCAL · SIN CONEXIÓN EXTERNA</span>
        </div>
      </footer>
    </div>
  );
}
createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
