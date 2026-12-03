import { test, expect } from "@playwright/test";
test("flujo seguro de simulación y programa", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByText("SIMULACIÓN ACTIVA")).toBeVisible();
  await page.getByRole("button", { name: "Referenciar XYZ" }).click();
  await page.getByRole("button", { name: "X positivo" }).click();
  await expect(page.getByText("5.00", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Programa", exact: true }).click();
  await page.locator("textarea").fill("G21\nG90\nG1 X10 Y10 F600");
  await page.getByRole("button", { name: "Validar contenido" }).click();
  await page.getByRole("button", { name: "Ejecutar simulación" }).click();
  await expect(page.getByText("100%", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "PARADA" }).click();
  await expect(page.getByText("RECUPERACIÓN REQUERIDA")).toBeVisible();
});

test("importación de archivo y secuencia virtual", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Referenciar XYZ" }).click();
  await page.getByRole("button", { name: "Programa", exact: true }).click();
  await page.locator('input[type="file"]').setInputFiles({
    name: "ejemplo.gcode",
    mimeType: "text/plain",
    buffer: Buffer.from("G21\nG90\nG1 X5 Y5 F600"),
  });
  await expect(page.getByText("1 segmentos", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Ejecutar simulación" }).click();
  await expect(page.getByText("100%", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Física", exact: true }).click();
  await page.getByRole("button", { name: "Sensor virtual: LIBRE" }).click();
  await page
    .getByRole("button", { name: "Ejecutar secuencia virtual de nueve etapas" })
    .click();
  await expect(
    page.getByText("SIM · Secuencia finalizada; liberación virtual"),
  ).toBeVisible({ timeout: 10000 });
});

test("movimiento absoluto y perfil local no conservan referencia", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Referenciar XYZ" }).click();
  await page.getByLabel("Destino X").fill("25");
  await page.getByRole("button", { name: "Mover a XYZ virtual" }).click();
  await expect(page.getByText("25.00", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Ajustes", exact: true }).click();
  await page.getByLabel("Nombre del perfil").fill("Ensayo");
  await page.getByRole("button", { name: "Guardar perfil" }).click();
  await page.getByRole("button", { name: "Cargar perfil" }).click();
  await expect(page.getByText("DESCONOCIDA", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Tema claro" }).click();
  await expect(page.locator(".app")).toHaveClass(/light/);
});

test("avisos y estados del tema claro mantienen contraste", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Ajustes", exact: true }).click();
  await page.getByRole("button", { name: "Tema claro" }).click();
  await page.getByRole("button", { name: "Control", exact: true }).click();
  await page
    .getByRole("button", { name: "Cargar tres pétalos · MATLAB" })
    .click();
  await expect(page.locator(".message").first()).toBeVisible();
  const ratios = await page
    .locator(".message, .live, .telemetry .warn")
    .evaluateAll((elements) =>
      elements.map((el) => {
        const rgb = (s: string) =>
          (s.match(/\d+/g) || []).slice(0, 3).map(Number);
        const fg = rgb(getComputedStyle(el).color);
        let parent: Element | null = el;
        while (
          parent &&
          getComputedStyle(parent).backgroundColor === "rgba(0, 0, 0, 0)"
        )
          parent = parent.parentElement;
        const bg = rgb(getComputedStyle(parent!).backgroundColor);
        const luminance = (v: number[]) =>
          v
            .map((n) => {
              const x = n / 255;
              return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
            })
            .reduce((sum, n, i) => sum + n * [0.2126, 0.7152, 0.0722][i], 0);
        const a = luminance(fg),
          b = luminance(bg);
        return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
      }),
    );
  expect(ratios.length).toBeGreaterThanOrEqual(3);
  for (const ratio of ratios) expect(ratio).toBeGreaterThanOrEqual(4.5);
});

test("panel físico parte bloqueado y permite registrar calibración sin conectar", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByLabel("PROTOCOLO").selectOption("marlin");
  await page
    .getByRole("button", { name: "Equipo físico", exact: true })
    .click();
  await expect(
    page.getByText("Conecta USB para diagnóstico. AUX no disponible."),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Autorizar sesión" }),
  ).toBeDisabled();
  await page
    .getByText("Asistente de calibración: mediciones y revisión")
    .click();
  await page.getByLabel("Recorrido mm").fill("100");
  await expect(page.getByLabel("Manifiesto de calibración")).toHaveValue(
    /"travel_mm": 100/,
  );
  await expect(
    page.getByRole("button", { name: "Homing XYZ supervisado" }),
  ).toBeDisabled();
});

test("Dashboard v3 por Web Serial virtual: consulta, arma, mueve, DRY y parada", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const sent: string[] = [];
    (window as any).testSent = sent;
    let controller: ReadableStreamDefaultController<Uint8Array>;
    const encoder = new TextEncoder();
    let armed = false,
      moving = false,
      x = 1;
    const emit = (text: string) => controller.enqueue(encoder.encode(text));
    const port = {
      readable: new ReadableStream<Uint8Array>({
        start(c) {
          controller = c;
        },
      }),
      writable: new WritableStream<Uint8Array>({
        write(bytes) {
          const cmd = new TextDecoder().decode(bytes).trim();
          sent.push(cmd);
          if (cmd === "STATUS")
            emit(
              `STATUS ARM=${+armed} MOV=${+moving} IMAN=0 AUTO=0 RESTANTE_MS=0\r\nPOS X=${x}.000 Y=1.000 Z=1.000\r\nLIMIT X=0 Y=0\r\nSENSOR METAL=0\r\nOK STATUS\r\n`,
            );
          if (cmd === "ARM") {
            armed = true;
            emit("OK ARM\r\n");
          }
          if (cmd === "X+1") {
            moving = true;
            emit("EVENT MOVIMIENTO_INICIADO\r\n");
            setTimeout(() => {
              x++;
              moving = false;
              emit(`POS X=${x}.000 Y=1.000 Z=1.000\r\nOK MOVE\r\n`);
            }, 500);
          }
          if (cmd.startsWith("DRY "))
            emit(
              "ESTIMADO_IMAN_MS=20300\r\nEVENT DRY_INICIADO\r\nPOS X=1.000 Y=0.000 Z=0.000\r\nOK DRY\r\n",
            );
          if (cmd === "!")
            emit("EVENT STOP\r\nERR REFERENCIAS_INVALIDADAS\r\n");
        },
      }),
      async open() {
        setTimeout(() => {
          emit("MATHBOT RE");
          emit("ADY\r\nVERSION 3.0\r\nUNITS MM\r\nMAX X=237 Y=295 Z=48\r\n");
        }, 50);
      },
      async close() {},
    };
    Object.defineProperty(navigator, "serial", {
      value: { requestPort: async () => port },
      configurable: true,
    });
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Conectar USB" }).click();
  await page
    .getByRole("button", { name: "Equipo físico", exact: true })
    .click();
  await expect(
    page.getByText("Banner v3 identificado", { exact: false }),
  ).toBeVisible();
  await page.getByRole("button", { name: "STATUS", exact: true }).click();
  await page.getByLabel(/He verificado el área/).check();
  await page.getByRole("button", { name: "Autorizar y armar" }).click();
  await page.getByRole("button", { name: "STATUS", exact: true }).click();
  await page.getByRole("button", { name: "X+ 1 mm" }).click();
  await page.getByRole("button", { name: "STATUS", exact: true }).click();
  await expect(page.getByText(/MOV=1/).first()).toBeVisible();
  await expect(page.getByRole("button", { name: "X+ 1 mm" })).toBeEnabled();
  await page.getByRole("button", { name: "STATUS", exact: true }).click();
  await page.getByText("Previsualizar presupuesto de transporte").click();
  page.once("dialog", (dialog) => dialog.accept());
  await page
    .getByRole("button", { name: "Ejecutar DRY físico supervisado" })
    .click();
  await expect(
    page.getByText(/Presupuesto informado por el firmware: 20300 ms/),
  ).toBeVisible();
  await page.getByRole("button", { name: "PARADA" }).click();
  await expect
    .poll(() => page.evaluate(() => (window as any).testSent))
    .toEqual([
      "STATUS",
      "ARM",
      "STATUS",
      "X+1",
      "STATUS",
      "STATUS",
      "DRY 0 0 1 1 0 1 0",
      "!",
    ]);
});

test("Dashboard virtual seleccionado explícitamente no requiere USB", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByLabel("PROTOCOLO").selectOption("virtual");
  await page.getByRole("button", { name: "Conectar USB" }).click();
  await expect(
    page.getByText("DASHBOARD VIRTUAL", { exact: true }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Equipo físico", exact: true })
    .click();
  await expect(page.getByText("SIMULACIÓN DE PROTOCOLO")).toBeVisible();
  await expect(
    page.getByText("Banner v3 identificado", { exact: false }),
  ).toBeVisible();
  await page.getByRole("button", { name: "STATUS", exact: true }).click();
  await expect(page.getByText(/X=NA Y=NA Z=NA/).first()).toBeVisible();
});
