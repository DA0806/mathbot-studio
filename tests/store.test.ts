import { describe, it, expect, beforeEach, vi } from "vitest";
import { useMachine } from "../src/store";
import { referenceLimits, zero } from "../src/core/motion";
beforeEach(() =>
  useMachine.setState({
    mode: "simulation",
    status: "idle",
    referenced: false,
    position: zero(),
    origin: zero(),
    limits: referenceLimits,
    feed: 600,
    maxFeed: 2000,
    program: null,
    progress: 0,
    magnet: false,
    sensor: false,
    operation: 0,
    logs: [],
  }),
);
describe("operaciones simuladas", () => {
  it("bloquea movimiento antes de referencia y fuera de límites", () => {
    let s = useMachine.getState();
    s.jog("x", 5);
    expect(useMachine.getState().position.x).toBe(0);
    s.home();
    s.jog("x", -1);
    expect(useMachine.getState().position.x).toBe(0);
    s.jog("x", 5);
    expect(useMachine.getState().position.x).toBe(5);
  });
  it("parada invalida referencia y programa y requiere recuperación", () => {
    let s = useMachine.getState();
    s.home();
    s.load("G1 X1 F500");
    s.stop();
    s = useMachine.getState();
    expect(s.status).toBe("error");
    expect(s.referenced).toBe(false);
    expect(s.program).toBeNull();
    s.recover();
    expect(useMachine.getState().status).toBe("idle");
    expect(useMachine.getState().referenced).toBe(false);
  });
  it("sensor ausente detiene la secuencia sin fingir liberación", async () => {
    vi.useFakeTimers();
    const s = useMachine.getState();
    s.home();
    const done = s.physics();
    await vi.runAllTimersAsync();
    await done;
    expect(useMachine.getState().status).toBe("error");
    expect(
      useMachine
        .getState()
        .logs.some((l) => l.text.includes("Sensor no detecta")),
    ).toBe(true);
    vi.useRealTimers();
  });
  it("secuencia virtual completa con sensor presente", async () => {
    vi.useFakeTimers();
    const s = useMachine.getState();
    s.home();
    useMachine.setState({ sensor: true });
    const done = s.physics();
    await vi.runAllTimersAsync();
    await done;
    expect(useMachine.getState().status).toBe("idle");
    expect(useMachine.getState().magnet).toBe(false);
    expect(
      useMachine.getState().logs.filter((l) => /SIM · [1-9]\/9/.test(l.text)),
    ).toHaveLength(9);
    vi.useRealTimers();
  });
});
