import { CommandQueue, type Transport } from "./serial";

/** Diagnostic adapter. It intentionally exposes no arbitrary TX or motion. */
export class MarlinDiagnostic {
  private readonly queue: CommandQueue;
  private identity = "";
  private recognized = false;
  private phase: "opening" | "startup" | "active" | "closed" = "opening";
  private closing?: Promise<void>;
  constructor(
    private readonly transport: Transport,
    private readonly log: (line: string) => void,
    private readonly onFailure: (reason: string) => void = () => {},
    private readonly startupGraceMs = 2000,
  ) {
    this.queue = new CommandQueue(async (command) => {
      this.log("TX · " + command);
      await this.transport.write(command);
    });
  }
  async open(baud: number) {
    await this.transport.open(baud);
    this.phase = "startup";
    this.transport.read(
      (line) => {
        this.log("RX · " + line);
        if (/^start\s*$/i.test(line)) {
          if (this.phase === "startup") return;
          this.queue.fail("Reinicio inesperado");
          this.recognized = false;
          this.phase = "closed";
          this.onFailure("Reinicio inesperado");
          return;
        }
        if (line.includes("FIRMWARE_NAME:")) this.identity += line;
        this.queue.receive(line);
      },
      () => {
        this.queue.fail("Desconexión");
        this.recognized = false;
        this.phase = "closed";
        this.onFailure("Desconexión");
      },
    );
    await new Promise<void>((resolve) => setTimeout(resolve, this.startupGraceMs));
    if (this.phase !== "startup") throw Error("Sesión cerrada durante el arranque");
    this.phase = "active";
    await this.queue.send("M115");
    this.recognized = /FIRMWARE_NAME:.*MARLIN/i.test(this.identity);
    return this.identity;
  }
  async position() {
    if (!this.recognized) throw Error("Firmware no reconocido");
    await this.queue.send("M114");
  }
  async endstops() {
    if (!this.recognized) throw Error("Firmware no reconocido");
    await this.queue.send("M119");
  }
  async close() {
    if (this.closing) return this.closing;
    this.phase = "closed";
    this.recognized = false;
    this.queue.fail("Sesión cerrada");
    this.closing = this.transport.close();
    await this.closing;
  }
}
