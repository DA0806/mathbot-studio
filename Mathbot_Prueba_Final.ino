#include <Arduino.h>
#include <string.h>
#include <stdlib.h>

// ===========================================
// MATHBOT - PRUEBA FINAL
// Arduino Mega 2560 + RAMPS 1.4 + DRV8825
// Electroiman: 30 segundos
// ===========================================

// Pines de los motores
const byte STEP_PIN[] = {54, 60, 46};
const byte DIR_PIN[]  = {55, 61, 48};
const byte EN_PIN[]   = {38, 56, 62};

// Finales de carrera
const byte X_MAX = 2;
const byte Y_MIN = 14;
const byte Z_MIN = 18;

// Electroiman y sensor
const byte RELE = 11;
const byte SENSOR = 4;

// Configuracion
const bool USAR_Z_MIN = false;
const bool INVERTIR[] = {false, false, false};

const bool RELE_ACTIVO_LOW = true;
const byte RELE_ON = RELE_ACTIVO_LOW ? LOW : HIGH;
const byte RELE_OFF = RELE_ACTIVO_LOW ? HIGH : LOW;

// Velocidad de los motores
const unsigned int RETARDO_US = 900;
const unsigned int ARRANQUE_US = 1500;

// TIEMPO DEL ELECTROIMAN: 30 SEGUNDOS
const unsigned long IMAN_MS = 30000UL;

// Distancias de movimiento
const unsigned int PASOS_XY = 400;
const unsigned int PASOS_Z = 100;

const unsigned int MAX_XY = 2000;
const unsigned int MAX_Z = 4000;

// Variables del sistema
bool armado = false;
bool bloqueado = false;
bool moviendo = false;
bool iman = false;
bool alto = false;

byte mascara = 0;

unsigned int total = 0;
unsigned int hechos = 0;

unsigned long ultimo = 0;
unsigned long inicioIman = 0;

char buffer[32];
byte longitud = 0;
bool descartar = false;

// ===========================================
// FINALES DE CARRERA
// ===========================================

bool limitesLibres() {
  return digitalRead(X_MAX) == LOW &&
         digitalRead(Y_MIN) == LOW &&
         (!USAR_Z_MIN || digitalRead(Z_MIN) == LOW);
}

void mostrarLimite(const char *nombre, byte pin) {
  Serial.print(nombre);

  Serial.println(digitalRead(pin) == HIGH
                 ? ": ACTIVADO / ABIERTO"
                 : ": LIBRE");
}

void limites() {

  mostrarLimite("X MAX", X_MAX);
  mostrarLimite("Y MIN", Y_MIN);

  if (USAR_Z_MIN) {
    mostrarLimite("Z MIN", Z_MIN);
  } else {
    Serial.println(F("Z MIN: NO CONFIGURADO"));
  }
}

// ===========================================
// SENSOR INDUCTIVO
// ===========================================

void sensor() {

  byte v = digitalRead(SENSOR);

  Serial.println(v == LOW
    ? F("D4 LOW: METAL (si interfaz NPN verificada)")
    : F("D4 HIGH: SIN METAL o senal desconectada"));
}

// ===========================================
// ELECTROIMAN
// ===========================================

void apagarIman() {
  digitalWrite(RELE, RELE_OFF);
  iman = false;
}

// ===========================================
// CONTROL Y PARADA
// ===========================================

void finMovimiento() {

  for (byte i = 0; i < 3; ++i) {
    digitalWrite(STEP_PIN[i], LOW);
  }

  // Liberar X e Y para reducir consumo
  digitalWrite(EN_PIN[0], HIGH);
  digitalWrite(EN_PIN[1], HIGH);

  // Z mantiene su torque
  alto = false;
  moviendo = false;
}

void parada() {

  finMovimiento();
  apagarIman();

  armado = false;
  bloqueado = true;

  Serial.println(F("STOP: bloqueado. Z puede seguir habilitado."));
}

void apagarMotores() {

  parada();

  for (byte i = 0; i < 3; ++i) {
    digitalWrite(EN_PIN[i], HIGH);
  }

  Serial.println(F("OFF: drivers deshabilitados. Asegurar Z antes de OFF."));
}

// ===========================================
// MENU PRINCIPAL
// ===========================================

void menu() {

  Serial.println(F("=============================="));
  Serial.println(F("       MATHBOT LISTO"));
  Serial.println(F("=============================="));

  Serial.println(F("ARM = Habilitar movimientos"));
  Serial.println(F("X+ X- = Motor X"));
  Serial.println(F("Y+ Y- = Motor Y"));
  Serial.println(F("Z+ Z- = Motor Z"));
  Serial.println(F("XY+ XY- = Movimiento simultaneo"));

  Serial.println(F("M3 = Electroiman 30 segundos"));
  Serial.println(F("M5 = Apagar electroiman"));

  Serial.println(F("S = Sensor inductivo"));
  Serial.println(F("M119 = Finales de carrera"));
  Serial.println(F("STATUS = Estado general"));

  Serial.println(F("! o STOP = Detener"));
  Serial.println(F("OFF = Desactivar motores"));
}

// ===========================================
// INICIAR MOVIMIENTO
// ===========================================

void iniciar(byte m, bool sentido, unsigned int n) {

  if (!armado || moviendo || iman || !limitesLibres()) {

    Serial.println(F("BLOQUEADO: revisar limites, ARM y estado."));
    return;
  }

  mascara = m;
  total = n;
  hechos = 0;
  alto = false;

  for (byte i = 0; i < 3; ++i) {

    if (m & (1 << i)) {

      digitalWrite(DIR_PIN[i], sentido ^ INVERTIR[i]);
      digitalWrite(STEP_PIN[i], LOW);
      digitalWrite(EN_PIN[i], LOW);
    }
  }

  ultimo = micros();
  moviendo = true;

  Serial.println(F("MOVIMIENTO INICIADO"));
}

// ===========================================
// ACTUALIZAR MOVIMIENTO
// ===========================================

void actualizarMovimiento() {

  if (!moviendo) return;

  if (!limitesLibres()) {

    parada();
    Serial.println(F("LIMITE ACTIVO O CABLE ABIERTO"));
    return;
  }

  // Aceleracion y desaceleracion gradual

  unsigned int restantes = total - 1 - hechos;

  unsigned int avance =
    hechos < restantes ? hechos : restantes;

  unsigned int rampa = total / 4;

  if (rampa == 0) rampa = 1;

  unsigned int espera = RETARDO_US;

  if (avance < rampa) {

    espera = ARRANQUE_US -
      (unsigned long)(ARRANQUE_US - RETARDO_US)
      * avance / rampa;
  }

  unsigned long ahora = micros();

  if (ahora - ultimo < espera) return;

  ultimo = ahora;
  alto = !alto;

  for (byte i = 0; i < 3; ++i) {

    if (mascara & (1 << i)) {

      digitalWrite(STEP_PIN[i], alto ? HIGH : LOW);
    }
  }

  if (!alto && ++hechos >= total) {

    finMovimiento();

    Serial.println(F("OK: pulsos enviados; verificar movimiento real."));
  }
}

// ===========================================
// EJECUTAR COMANDOS
// ===========================================

void ejecutar(char *cmd) {

  for (char *p = cmd; *p; ++p) {

    if (*p >= 'a' && *p <= 'z') {
      *p -= 32;
    }
  }

  if (!*cmd) return;

  // Parada
  if (!strcmp(cmd, "STOP")) {

    parada();
    return;
  }

  // Desactivar motores
  if (!strcmp(cmd, "OFF")) {

    apagarMotores();
    return;
  }

  // Apagar electroiman
  if (!strcmp(cmd, "M5")) {

    apagarIman();

    Serial.println(F("ELECTROIMAN OFF"));
    return;
  }

  // Finales de carrera
  if (!strcmp(cmd, "M119")) {

    limites();
    return;
  }

  // Sensor
  if (!strcmp(cmd, "S")) {

    sensor();
    return;
  }

  // Estado general
  if (!strcmp(cmd, "STATUS")) {

    Serial.println(F("========================"));
    Serial.println(F("ESTADO DEL MATHBOT"));

    Serial.print(F("ARM: "));
    Serial.println(armado ? F("SI") : F("NO"));

    Serial.print(F("BLOQUEO STOP: "));
    Serial.println(bloqueado ? F("SI") : F("NO"));

    Serial.print(F("MOVIMIENTO: "));
    Serial.println(moviendo ? F("SI") : F("NO"));

    Serial.print(F("RELE ordenado: "));
    Serial.println(iman ? F("ON") : F("OFF"));

    limites();
    sensor();

    return;
  }

  // Habilitar movimientos
  if (!strcmp(cmd, "ARM")) {

    if (moviendo || iman || !limitesLibres()) {

      Serial.println(F("ARM rechazado: revisar estado/limites"));
      return;
    }

    armado = true;
    bloqueado = false;

    Serial.println(F("ARM OK: movimientos habilitados"));
    return;
  }

  // Encender electroiman durante 30 segundos
  if (!strcmp(cmd, "M3")) {

    if (bloqueado || moviendo || iman) {

      Serial.println(F("BLOQUEADO u OCUPADO: ARM tras STOP"));
      return;
    }

    digitalWrite(RELE, RELE_ON);

    inicioIman = millis();
    iman = true;

    Serial.println(F("ELECTROIMAN ON - 30 SEGUNDOS"));

    return;
  }

  // Identificar eje
  char *p = cmd;
  byte m = 0;

  if (!strncmp(p, "XY", 2)) {

    m = 3;
    p += 2;

  } else if (*p == 'X') {

    m = 1;
    ++p;

  } else if (*p == 'Y') {

    m = 2;
    ++p;

  } else if (*p == 'Z') {

    m = 4;
    ++p;
  }

  // Procesar movimiento
  if (m && (*p == '+' || *p == '-')) {

    bool sentido = (*p++ == '+');

    unsigned int maximo =
      (m == 4 ? MAX_Z : MAX_XY);

    unsigned long n =
      (m == 4 ? PASOS_Z : PASOS_XY);

    if (*p) {

      if (*p != ' ') {

        Serial.println(F("FORMATO INVALIDO"));
        return;
      }

      while (*p == ' ') ++p;

      if (*p < '0' || *p > '9') {

        Serial.println(F("PASOS INVALIDOS"));
        return;
      }

      char *fin;
      n = strtoul(p, &fin, 10);

      if (*fin || n == 0 || n > maximo) {

        Serial.println(F("PASOS FUERA DE RANGO"));
        return;
      }
    }

    iniciar(m, sentido, (unsigned int)n);
    return;
  }

  Serial.println(F("COMANDO DESCONOCIDO"));
}

// ===========================================
// SETUP
// ===========================================

void setup() {

  // Electroiman inicialmente apagado
  digitalWrite(RELE, RELE_OFF);
  pinMode(RELE, OUTPUT);

  // Configurar motores
  for (byte i = 0; i < 3; ++i) {

    digitalWrite(EN_PIN[i], HIGH);
    pinMode(EN_PIN[i], OUTPUT);

    digitalWrite(STEP_PIN[i], LOW);
    pinMode(STEP_PIN[i], OUTPUT);

    pinMode(DIR_PIN[i], OUTPUT);
  }

  // Configurar finales de carrera
  pinMode(X_MAX, INPUT_PULLUP);
  pinMode(Y_MIN, INPUT_PULLUP);

  if (USAR_Z_MIN) {
    pinMode(Z_MIN, INPUT_PULLUP);
  }

  // Configurar sensor
  pinMode(SENSOR, INPUT_PULLUP);

  Serial.begin(115200);

  menu();
}

// ===========================================
// LOOP PRINCIPAL
// ===========================================

void loop() {

  if (Serial.available()) {

    char c = Serial.read();

    // Parada por software
    if (c == '!') {

      longitud = 0;
      descartar = true;

      parada();

    } else if (c == '\n' || c == '\r') {

      if (!descartar && longitud) {

        buffer[longitud] = 0;
        ejecutar(buffer);
      }

      longitud = 0;
      descartar = false;

    } else if (!descartar) {

      if (longitud < sizeof(buffer) - 1) {

        buffer[longitud++] = c;

      } else {

        longitud = 0;
        descartar = true;

        Serial.println(F("COMANDO DEMASIADO LARGO"));
      }
    }
  }

  actualizarMovimiento();

  // Apagado automatico del electroiman
  if (iman && millis() - inicioIman >= IMAN_MS) {

    apagarIman();

    Serial.println(F("ELECTROIMAN OFF - FIN DEL TIEMPO"));
  }
}