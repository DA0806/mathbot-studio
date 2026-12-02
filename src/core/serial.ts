export interface Transport {
  open(baud: number): Promise<void>;
  write(line: string): Promise<void>;
  read(onLine: (line: string) => void, onEnd: (error?: unknown) => void): void;
  close(): Promise<void>;
}
export class WebSerialTransport implements Transport {
  private port: SerialPort;
  private reader?: ReadableStreamDefaultReader<Uint8Array>;
  private writer?: WritableStreamDefaultWriter<Uint8Array>;
  private active = false;
  private readLoop?: Promise<void>;
  private closing?: Promise<void>;
  constructor(port: SerialPort) {
    this.port = port;
  }
  async open(baud: number) {
    await this.port.open({ baudRate: baud });
    if (!this.port.writable) throw Error("Puerto no disponible");
    this.writer = this.port.writable.getWriter();
    this.active = true;
  }
  async write(line: string) {
    if (!this.writer) throw Error("Puerto no disponible");
    await this.writer.write(new TextEncoder().encode(line + "\n"));
  }
  read(onLine: (line: string) => void, onEnd: (error?: unknown) => void) {
    this.readLoop = (async () => {
      let buffer = "";
      const decoder = new TextDecoder();
      try {
        if (!this.port.readable) throw Error("Puerto no disponible");
        this.reader = this.port.readable.getReader();
        while (this.active) {
          const r = await this.reader.read();
          if (r.done) break;
          buffer += decoder.decode(r.value, { stream: true });
          let i;
          while ((i = buffer.indexOf("\n")) >= 0) {
            onLine(buffer.slice(0, i).replace(/\r$/, ""));
            buffer = buffer.slice(i + 1);
          }
        }
        if (this.active) onEnd(Error("Puerto desconectado"));
      } catch (e) {
        if (this.active) onEnd(e);
      } finally {
        this.reader?.releaseLock();
        this.reader = undefined;
      }
    })();
  }
  async close() {
    if (this.closing) return this.closing;
    this.active = false;
    this.closing = (async () => {
      try {
        await this.reader?.cancel();
        await this.readLoop;
      } finally {
        this.writer?.releaseLock();
        this.writer = undefined;
        await this.port.close();
      }
    })();
    return this.closing;
  }
}
export class CommandQueue {
  private pending?: {
    resolve: () => void;
    reject: (e: Error) => void;
    timer: ReturnType<typeof setTimeout>;
  };
  private closed = false;
  constructor(
    private tx: (s: string) => Promise<void>,
    private timeout = 3000,
  ) {}
  async send(line: string, timeout = this.timeout) {
    if (this.closed || this.pending)
      throw Error("Cola ocupada o sesión inválida");
    return new Promise<void>((resolve, reject) => {
      const timer = setTimeout(
        () => this.fail("Tiempo de respuesta agotado"),
        timeout,
      );
      this.pending = { resolve, reject, timer };
      this.tx(line).catch(() => this.fail("Error de transmisión"));
    });
  }
  receive(line: string) {
    if (!this.pending) return;
    if (/^ok(?:\s|$)/i.test(line)) {
      clearTimeout(this.pending.timer);
      this.pending.resolve();
      this.pending = undefined;
    } else if (/^(?:error|resend|rs\s*:)|(?:echo:\s*)?home\b.*\bfirst\b|homing\s+failed/i.test(line)) this.fail(line);
  }
  fail(message: string) {
    this.closed = true;
    if (this.pending) {
      clearTimeout(this.pending.timer);
      this.pending.reject(Error(message));
      this.pending = undefined;
    }
  }
}
