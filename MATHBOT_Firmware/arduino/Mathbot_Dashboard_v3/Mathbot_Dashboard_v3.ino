#include <Arduino.h>
#include <stdlib.h>
#include <string.h>

// ==============================================
// MATHBOT - CONTROL PARA DASHBOARD
// Arduino Mega 2560 + RAMPS 1.4 + DRV8825
// ==============================================

// PINES DE LOS MOTORES
const byte STEP_PIN[] = {54, 60, 46};
const byte DIR_PIN[]  = {55, 61, 48};
const byte EN_PIN[]   = {38, 56, 62};

// FINALES DE CARRERA
const byte LIM_X = 2;
const byte LIM_Y = 14;

// ELECTROIMAN Y SENSOR
const byte RELE = 11;
const byte SENSOR = 4;

const byte RELE_ON = LOW;
const byte RELE_OFF = HIGH;

// CALIBRACION
const float STEPS_PER_MM[] = {
  200.0,
  200.0,
  2000.0
};

// LIMITES VIRTUALES EN MM
const float MAX_MM[] = {
  237.0,
  295.0,
  48.0
};

// DIRECCION DE LOS MOTORES
const bool INVERTIR[] = {
  false, false, false
};

// VELOCIDADES
const unsigned int RETARDO_US = 900;
const unsigned int RETARDO_Y_US = 600;
const unsigned int HOME_US = 1500;

// TIEMPO MAXIMO DEL ELECTROIMAN
const unsigned long IMAN_MS = 30000UL;

// VARIABLES DE POSICION
long posicion[3] = {0, 0, 0};
bool referencia[3] = {false, false, false};

bool armado = false;
bool iman = false;

unsigned long inicioIman = 0;

// MODOS DE MOVIMIENTO
const byte IDLE = 0;
const byte NORMAL = 1;
const byte SEEK = 2;
const byte BACK = 3;

byte modo = IDLE;

// CONTROL DE MOTORES
int sentido[3];

unsigned long distancia[3];
unsigned long acumulado[3];

unsigned long total = 0;
unsigned long hechos = 0;
unsigned long ultimoPulso = 0;

bool pulsoAlto = false;
byte mascaraPulso = 0;

// HOMING
byte ejeHome = 0;
int direccionHome = 0;

// TRANSPORTE AUTOMATICO
bool automatico = false;
bool pruebaSeca = false;

byte fase = 0;

long puntoA[3];
long puntoB[3];
long zSeguro = 0;

unsigned long inicioEspera = 0;

// COMUNICACION SERIAL
char buffer[128];
byte longitud = 0;
bool descartar = false;

// ==============================================
// CONVERSION DE UNIDADES
// ==============================================

long mmAPulsos(byte eje, float mm) {

  float valor = mm * STEPS_PER_MM[eje];

  return (long)(valor >= 0
                ? valor + 0.5
                : valor - 0.5);
}

float pulsosAMm(byte eje, long pulsos) {

  return pulsos / STEPS_PER_MM[eje];
}

// ==============================================
// FINALES DE CARRERA
// ==============================================

bool limiteActivo(byte eje) {

  if (eje == 0)
    return digitalRead(LIM_X) == HIGH;

  if (eje == 1)
    return digitalRead(LIM_Y) == HIGH;

  return false;
}

bool limitesLibres() {

  return !limiteActivo(0) &&
         !limiteActivo(1);
}

bool referenciasListas() {

  return referencia[0] &&
         referencia[1] &&
         referencia[2];
}

// ==============================================
// CONTROL DEL ELECTROIMAN
// ==============================================

void encenderIman() {

  digitalWrite(RELE, RELE_ON);

  iman = true;
  inicioIman = millis();
}

void apagarIman() {

  digitalWrite(RELE, RELE_OFF);

  iman = false;
}

unsigned long tiempoRestanteIman() {

  if (!iman) return 0;

  unsigned long tiempo =
    millis() - inicioIman;

  if (tiempo >= IMAN_MS) return 0;

  return IMAN_MS - tiempo;
}

// ==============================================
// PARADA Y SEGURIDAD
// ==============================================

void finalizarMovimiento() {

  for (byte i = 0; i < 3; i++) {
    digitalWrite(STEP_PIN[i], LOW);
  }

  // Liberar X e Y para reducir consumo.
  digitalWrite(EN_PIN[0], HIGH);
  digitalWrite(EN_PIN[1], HIGH);

  // Z conserva torque si estaba habilitado.
  modo = IDLE;
  pulsoAlto = false;
}

void detenerTodo() {

  finalizarMovimiento();
  apagarIman();

  automatico = false;
  armado = false;

  // Invalidar las coordenadas.
  for (byte i = 0; i < 3; i++) {
    referencia[i] = false;
  }

  Serial.println(F("EVENT STOP"));
  Serial.println(F("ERR REFERENCIAS_INVALIDADAS"));
}

// ==============================================
// INFORMACION PARA EL DASHBOARD
// ==============================================

void mostrarPosicion() {

  Serial.print(F("POS"));

  for (byte i = 0; i < 3; i++) {

    Serial.print(' ');
    Serial.print((char)('X' + i));
    Serial.print('=');

    if (referencia[i]) {

      Serial.print(
        pulsosAMm(i, posicion[i]), 3
      );

    } else {

      Serial.print(F("NA"));
    }
  }

  Serial.println();
}

void mostrarLimites() {

  Serial.print(F("LIMIT X="));
  Serial.print(limiteActivo(0) ? 1 : 0);

  Serial.print(F(" Y="));
  Serial.println(limiteActivo(1) ? 1 : 0);
}

void mostrarSensor() {

  Serial.print(F("SENSOR METAL="));

  // Sensor NPN activo LOW.
  Serial.println(
    digitalRead(SENSOR) == LOW ? 1 : 0
  );
}

void mostrarEstado() {

  Serial.print(F("STATUS ARM="));
  Serial.print(armado ? 1 : 0);

  Serial.print(F(" MOV="));
  Serial.print(modo != IDLE ? 1 : 0);

  Serial.print(F(" IMAN="));
  Serial.print(iman ? 1 : 0);

  Serial.print(F(" AUTO="));
  Serial.print(automatico ? 1 : 0);

  Serial.print(F(" RESTANTE_MS="));
  Serial.println(tiempoRestanteIman());

  mostrarPosicion();
  mostrarLimites();
  mostrarSensor();

  Serial.println(F("OK STATUS"));
}

// ==============================================
// VALIDAR MOVIMIENTOS
// ==============================================

bool listoManual() {

  if (!armado ||
      modo != IDLE ||
      automatico ||
      !limitesLibres()) {

    Serial.println(F("ERR BLOQUEADO"));
    return false;
  }

  return true;
}

bool destinoValido(byte eje, long p) {

  return referencia[eje] &&
         p >= 0 &&
         p <= mmAPulsos(eje, MAX_MM[eje]);
}

// Estimacion conservadora de duracion.
unsigned long estimarMovimiento(
  const long desde[],
  const long hasta[]
) {

  unsigned long mayor = 0;

  for (byte i = 0; i < 3; i++) {

    unsigned long d =
      labs(hasta[i] - desde[i]);

    if (d > mayor) mayor = d;
  }

  if (mayor == 0) return 0;

  return mayor * 4UL + 500UL;
}

bool tiempoImanSuficiente(const long objetivo[]) {

  if (!iman) return true;

  unsigned long estimado =
    estimarMovimiento(posicion, objetivo);

  return estimado + 1000UL <
         tiempoRestanteIman();
}

// ==============================================
// INICIAR MOVIMIENTO
// ==============================================

bool iniciarMovimiento(
  const long objetivo[],
  byte nuevoModo
) {

  total = 0;

  for (byte i = 0; i < 3; i++) {

    long diferencia =
      objetivo[i] - posicion[i];

    sentido[i] =
      diferencia >= 0 ? 1 : -1;

    distancia[i] = labs(diferencia);

    acumulado[i] = 0;

    if (distancia[i] > total) {
      total = distancia[i];
    }
  }

  if (total == 0) return false;

  for (byte i = 0; i < 3; i++) {

    if (distancia[i] > 0) {

      bool dir =
        (sentido[i] > 0) ^ INVERTIR[i];

      digitalWrite(DIR_PIN[i], dir);
      digitalWrite(STEP_PIN[i], LOW);
      digitalWrite(EN_PIN[i], LOW);
    }
  }

  hechos = 0;
  pulsoAlto = false;
  mascaraPulso = 0;

  ultimoPulso = micros();
  modo = nuevoModo;

  Serial.println(F("EVENT MOVIMIENTO_INICIADO"));

  return true;
}

void iniciarManual(const long objetivo[]) {

  if (!tiempoImanSuficiente(objetivo)) {

    Serial.println(F("ERR TIEMPO_IMAN_INSUFICIENTE"));
    return;
  }

  if (!iniciarMovimiento(objetivo, NORMAL)) {

    mostrarPosicion();

    Serial.println(F("OK MOVE"));
  }
}

// ==============================================
// ACTUALIZACION DE LOS MOTORES
// ==============================================

void actualizarMovimiento() {

  if (modo == IDLE) return;

  // PROTECCION DURANTE HOMING
  if (modo == SEEK) {

    byte otro = ejeHome == 0 ? 1 : 0;

    if (limiteActivo(otro)) {

      detenerTodo();
      Serial.println(F("ERR LIMITE_INESPERADO"));
      return;
    }

    if (limiteActivo(ejeHome)) {

      finalizarMovimiento();

      long objetivo[3] = {
        posicion[0],
        posicion[1],
        posicion[2]
      };

      // Alejarse 5 mm del interruptor.
      objetivo[ejeHome] -=
        direccionHome * mmAPulsos(ejeHome, 5.0);

      iniciarMovimiento(objetivo, BACK);

      return;
    }

  } else if (modo == BACK) {

    byte otro = ejeHome == 0 ? 1 : 0;

    if (limiteActivo(otro)) {

      detenerTodo();
      Serial.println(F("ERR LIMITE_INESPERADO"));
      return;
    }

  } else if (!limitesLibres()) {

    detenerTodo();

    Serial.println(F("ERR LIMITE_ACTIVADO"));
    return;
  }

  // VELOCIDAD INDEPENDIENTE PARA Y
  unsigned int velocidad =
    (distancia[1] > 0 &&
     distancia[0] == 0 &&
     distancia[2] == 0)
    ? RETARDO_Y_US : RETARDO_US;

  unsigned int espera =
    modo == NORMAL ? velocidad : HOME_US;

  // ACELERACION Y DESACELERACION
  if (modo == NORMAL) {

    unsigned long restantes =
      total - 1 - hechos;

    unsigned long avance =
      hechos < restantes ? hechos : restantes;

    unsigned long rampa = total / 4;

    if (rampa == 0) rampa = 1;

    if (avance < rampa) {

      espera = HOME_US -
        (unsigned long)(HOME_US - velocidad)
        * avance / rampa;
    }
  }

  unsigned long ahora = micros();

  if (ahora - ultimoPulso < espera) return;

  ultimoPulso = ahora;

  // GENERAR PULSOS COORDINADOS
  if (!pulsoAlto) {

    mascaraPulso = 0;

    for (byte i = 0; i < 3; i++) {

      acumulado[i] += distancia[i];

      if (acumulado[i] >= total) {

        acumulado[i] -= total;

        digitalWrite(STEP_PIN[i], HIGH);

        posicion[i] += sentido[i];

        mascaraPulso |= (1 << i);
      }
    }

    pulsoAlto = true;

  } else {

    for (byte i = 0; i < 3; i++) {

      if (mascaraPulso & (1 << i)) {

        digitalWrite(STEP_PIN[i], LOW);
      }
    }

    pulsoAlto = false;
    hechos++;

    if (hechos >= total) {

      byte anterior = modo;

      finalizarMovimiento();

      // HOMING SIN ENCONTRAR INTERRUPTOR
      if (anterior == SEEK) {

        detenerTodo();
        Serial.println(F("ERR HOME_NO_ENCONTRADO"));

        return;
      }

      // HOMING COMPLETADO
      if (anterior == BACK) {

        if (!limitesLibres()) {

          detenerTodo();
          Serial.println(F("ERR HOME_NO_LIBERADO"));

          return;
        }

        posicion[ejeHome] =
          direccionHome > 0
          ? mmAPulsos(ejeHome, MAX_MM[ejeHome])
          : 0;

        referencia[ejeHome] = true;

        mostrarPosicion();

        Serial.println(F("OK HOME"));

        return;
      }

      mostrarPosicion();

      // Durante PICK no informar fin del ciclo
      // hasta terminar toda la secuencia.
      if (!automatico) {

        Serial.println(F("OK MOVE"));
      }
    }
  }
}

// ==============================================
// HOMING ASISTIDO
// ==============================================

void homing(byte eje, int dir) {

  if (!listoManual() || iman) return;

  ejeHome = eje;
  direccionHome = dir;

  referencia[eje] = false;

  long objetivo[3] = {
    posicion[0],
    posicion[1],
    posicion[2]
  };

  // Buscar solamente dentro de 5 mm.
  objetivo[eje] +=
    dir * mmAPulsos(eje, 5.0);

  Serial.println(F("EVENT HOME_BUSCANDO"));

  iniciarMovimiento(objetivo, SEEK);
}

// ==============================================
// MOVIMIENTO RELATIVO
// ==============================================

void moverRelativo(char *cmd, bool ajuste) {

  if (!listoManual()) return;

  byte eje = cmd[0] - 'X';

  if (eje > 2) return;

  if (cmd[1] != '+' && cmd[1] != '-') {

    Serial.println(F("ERR FORMATO"));
    return;
  }

  int dir = cmd[1] == '+' ? 1 : -1;

  char *fin;
  char *inicio = cmd + 2;

  float mm = strtod(inicio, &fin);

  if (fin == inicio ||
      *fin ||
      !(mm > 0 && mm <= MAX_MM[eje])) {

    Serial.println(F("ERR DISTANCIA"));
    return;
  }

  // AJUSTE SIN REFERENCIA
  if (ajuste) {

    float maxAjuste =
      eje == 2 ? 5.0 : 50.0;

    if (referencia[eje] ||
        iman ||
        mm > maxAjuste) {

      Serial.println(F("ERR AJUSTE_NO_PERMITIDO"));
      return;
    }

  } else if (!referencia[eje]) {

    Serial.println(F("ERR SIN_REFERENCIA"));
    return;
  }

  long objetivo[3] = {
    posicion[0],
    posicion[1],
    posicion[2]
  };

  objetivo[eje] +=
    dir * mmAPulsos(eje, mm);

  if (!ajuste &&
      !destinoValido(eje, objetivo[eje])) {

    Serial.println(F("ERR FUERA_DEL_AREA"));
    return;
  }

  iniciarManual(objetivo);
}

// ==============================================
// MOVIMIENTOS ABSOLUTOS
// G1 X100 Y100
// G1 Z5
// ==============================================

void moverAbsoluto(char *cmd) {

  if (!listoManual()) return;

  long objetivo[3] = {
    posicion[0],
    posicion[1],
    posicion[2]
  };

  byte mascara = 0;

  char *token = strtok(cmd, " ");

  while ((token = strtok(NULL, " ")) != NULL) {

    byte eje = token[0] - 'X';

    if (eje > 2 ||
        (mascara & (1 << eje))) {

      Serial.println(F("ERR COORDENADA"));
      return;
    }

    char *fin;

    float mm = strtod(token + 1, &fin);

    if (fin == token + 1 ||
        *fin ||
        !(mm >= 0 && mm <= MAX_MM[eje])) {

      Serial.println(F("ERR FUERA_DEL_AREA"));
      return;
    }

    objetivo[eje] = mmAPulsos(eje, mm);

    if (!destinoValido(eje, objetivo[eje])) {

      Serial.println(F("ERR SIN_REFERENCIA"));
      return;
    }

    mascara |= (1 << eje);
  }

  // Mover Z por separado de XY.
  if (!mascara ||
      ((mascara & 4) && (mascara & 3))) {

    Serial.println(F("ERR MOVER_Z_POR_SEPARADO"));
    return;
  }

  iniciarManual(objetivo);
}

// ==============================================
// TRANSPORTE AUTOMATICO
// PICK AX AY AZ BX BY BZ ZSEGURO
//
// DRY ejecuta la misma secuencia sin iman.
// ==============================================

unsigned long estimarTransporte() {

  long aSeguro[3] = {
    puntoA[0],
    puntoA[1],
    zSeguro
  };

  long bSeguro[3] = {
    puntoB[0],
    puntoB[1],
    zSeguro
  };

  return
    estimarMovimiento(puntoA, aSeguro) +
    estimarMovimiento(aSeguro, bSeguro) +
    estimarMovimiento(bSeguro, puntoB) +
    2000UL;
}

void iniciarTransporte(char *cmd, bool seco) {

  if (!listoManual()) return;

  if (!referenciasListas() || iman) {

    Serial.println(F("ERR REVISAR_REFERENCIAS_IMAN"));
    return;
  }

  float valores[7];

  char *token = strtok(cmd, " ");

  for (byte i = 0; i < 7; i++) {

    token = strtok(NULL, " ");

    if (!token) {

      Serial.println(F("ERR FALTAN_COORDENADAS"));
      return;
    }

    char *fin;

    valores[i] = strtod(token, &fin);

    byte eje = i == 6 ? 2 : i % 3;

    if (fin == token ||
        *fin ||
        !(valores[i] >= 0 &&
          valores[i] <= MAX_MM[eje])) {

      Serial.println(F("ERR COORDENADAS_INVALIDAS"));
      return;
    }
  }

  if (strtok(NULL, " ") != NULL) {

    Serial.println(F("ERR DEMASIADOS_ARGUMENTOS"));
    return;
  }

  for (byte i = 0; i < 3; i++) {

    puntoA[i] = mmAPulsos(i, valores[i]);

    puntoB[i] = mmAPulsos(i, valores[i + 3]);
  }

  zSeguro = mmAPulsos(2, valores[6]);

  // Z positivo hacia abajo.
  if (zSeguro >= puntoA[2] ||
      zSeguro >= puntoB[2]) {

    Serial.println(F("ERR ALTURA_SEGURA_INVALIDA"));
    return;
  }

  unsigned long estimado = estimarTransporte();

  Serial.print(F("ESTIMADO_IMAN_MS="));
  Serial.println(estimado);

  // Evitar apagar el iman durante el transporte.
  if (estimado >= IMAN_MS) {

    Serial.println(F("ERR TRANSPORTE_DEMASIADO_LARGO"));
    return;
  }

  automatico = true;
  pruebaSeca = seco;
  fase = 0;

  Serial.println(
    seco ? F("EVENT DRY_INICIADO")
         : F("EVENT PICK_INICIADO")
  );
}

void moverAutoZ(long z) {

  long objetivo[3] = {
    posicion[0],
    posicion[1],
    z
  };

  iniciarMovimiento(objetivo, NORMAL);
}

void moverAutoXY(long x, long y) {

  long objetivo[3] = {
    x,
    y,
    posicion[2]
  };

  iniciarMovimiento(objetivo, NORMAL);
}

void actualizarTransporte() {

  if (!automatico || modo != IDLE) return;

  if (!armado ||
      !referenciasListas() ||
      !limitesLibres()) {

    detenerTodo();
    Serial.println(F("ERR TRANSPORTE_INTERRUMPIDO"));

    return;
  }

  switch (fase) {

    case 0:

      Serial.println(F("EVENT ALTURA_SEGURA"));

      moverAutoZ(zSeguro);

      fase = 1;
      break;

    case 1:

      Serial.println(F("EVENT IR_A_RECOGIDA"));

      moverAutoXY(puntoA[0], puntoA[1]);

      fase = 2;
      break;

    case 2:

      Serial.println(F("EVENT BAJAR_PARA_RECOGER"));

      moverAutoZ(puntoA[2]);

      fase = 3;
      break;

    case 3:

      // Verificar nuevamente antes de energizar.
      if (estimarTransporte() >= IMAN_MS) {

        detenerTodo();
        Serial.println(F("ERR TIEMPO_IMAN"));

        return;
      }

      if (!pruebaSeca) encenderIman();

      Serial.println(F("EVENT RECOGIDA"));

      inicioEspera = millis();

      fase = 4;
      break;

    case 4:

      // Dar tiempo al electroiman.
      if (millis() - inicioEspera < 400UL) return;

      Serial.println(F("EVENT LEVANTAR_PIEZA"));

      moverAutoZ(zSeguro);

      fase = 5;
      break;

    case 5:

      Serial.println(F("EVENT TRANSPORTAR_PIEZA"));

      moverAutoXY(puntoB[0], puntoB[1]);

      fase = 6;
      break;

    case 6:

      Serial.println(F("EVENT BAJAR_PARA_ENTREGAR"));

      moverAutoZ(puntoB[2]);

      fase = 7;
      break;

    case 7:

      apagarIman();

      Serial.println(F("EVENT LIBERAR_PIEZA"));

      inicioEspera = millis();

      fase = 8;
      break;

    case 8:

      if (millis() - inicioEspera < 400UL) return;

      Serial.println(F("EVENT RETIRAR_ELECTROIMAN"));

      moverAutoZ(zSeguro);

      fase = 9;
      break;

    case 9:

      automatico = false;

      mostrarPosicion();

      Serial.println(
        pruebaSeca ? F("OK DRY")
                   : F("OK PICK")
      );

      break;
  }
}

// ==============================================
// EJECUCION DE COMANDOS
// ==============================================

void ejecutar(char *cmd) {

  // Convertir a mayusculas.
  for (char *p = cmd; *p; p++) {

    if (*p >= 'a' && *p <= 'z') {
      *p -= 32;
    }
  }

  // PARADA
  if (!strcmp(cmd, "STOP")) {

    detenerTodo();
    return;
  }

  // APAGAR DRIVERS
  if (!strcmp(cmd, "OFF")) {

    detenerTodo();

    for (byte i = 0; i < 3; i++) {

      digitalWrite(EN_PIN[i], HIGH);
    }

    Serial.println(F("OK OFF"));

    return;
  }

  // CONSULTAS DEL DASHBOARD
  if (!strcmp(cmd, "STATUS")) {

    mostrarEstado();
    return;
  }

  if (!strcmp(cmd, "POS")) {

    mostrarPosicion();
    return;
  }

  if (!strcmp(cmd, "M119")) {

    mostrarLimites();
    return;
  }

  if (!strcmp(cmd, "S")) {

    mostrarSensor();
    return;
  }

  if (!strcmp(cmd, "PING")) {

    Serial.println(F("PONG"));
    return;
  }

  // APAGAR ELECTROIMAN
  if (!strcmp(cmd, "M5")) {

    if (automatico ||
        (iman && modo != IDLE)) {

      detenerTodo();

    } else {

      apagarIman();
    }

    Serial.println(F("OK M5"));
    return;
  }

  // No aceptar nuevos movimientos mientras
  // se realiza otro movimiento o ciclo.
  if (modo != IDLE || automatico) {

    Serial.println(F("ERR BUSY"));
    return;
  }

  // HABILITAR
  if (!strcmp(cmd, "ARM")) {

    if (!iman && limitesLibres()) {

      armado = true;

      Serial.println(F("OK ARM"));

    } else {

      Serial.println(F("ERR ARM_BLOQUEADO"));
    }

    return;
  }

  // ENCENDER ELECTROIMAN
  if (!strcmp(cmd, "M3")) {

    if (!listoManual() || iman) {

      Serial.println(F("ERR IMAN_BLOQUEADO"));
      return;
    }

    encenderIman();

    Serial.println(F("OK M3"));

    return;
  }

  // ESTABLECER ORIGEN MANUAL
  if (!strcmp(cmd, "ZERO")) {

    if (!listoManual() || iman) return;

    for (byte i = 0; i < 3; i++) {

      posicion[i] = 0;
      referencia[i] = true;
    }

    mostrarPosicion();

    Serial.println(F("OK ZERO"));

    return;
  }

  // REFERENCIA MANUAL DE Z
  if (!strcmp(cmd, "REFZ")) {

    if (!listoManual() || iman) return;

    posicion[2] = 0;
    referencia[2] = true;

    mostrarPosicion();

    Serial.println(F("OK REFZ"));

    return;
  }

  // BORRAR REFERENCIAS
  if (!strcmp(cmd, "UNREF")) {

    if (!listoManual() || iman) return;

    for (byte i = 0; i < 3; i++) {

      referencia[i] = false;
    }

    Serial.println(F("OK UNREF"));

    return;
  }

  // HOMING X CONFIRMADO HACIA LA IZQUIERDA
  if (!strcmp(cmd, "HX-")) {

    homing(0, -1);
    return;
  }

  // HOMING Y: SELECCIONAR DIRECCION VERIFICADA
  if (!strcmp(cmd, "HY-")) {

    homing(1, -1);
    return;
  }

  if (!strcmp(cmd, "HY+")) {

    homing(1, 1);
    return;
  }

  // TRANSPORTE AUTOMATICO
  if (!strncmp(cmd, "PICK ", 5)) {

    iniciarTransporte(cmd, false);
    return;
  }

  // PRUEBA SIN ELECTROIMAN
  if (!strncmp(cmd, "DRY ", 4)) {

    iniciarTransporte(cmd, true);
    return;
  }

  // COORDENADAS ABSOLUTAS
  if (!strncmp(cmd, "G1 ", 3)) {

    moverAbsoluto(cmd);
    return;
  }

  // AJUSTE SIN REFERENCIA
  if (cmd[0] == 'J' &&
      cmd[1] >= 'X' &&
      cmd[1] <= 'Z') {

    moverRelativo(cmd + 1, true);
    return;
  }

  // MOVIMIENTO RELATIVO
  if (cmd[0] >= 'X' && cmd[0] <= 'Z') {

    moverRelativo(cmd, false);
    return;
  }

  Serial.println(F("ERR COMANDO_DESCONOCIDO"));
}

// ==============================================
// SETUP
// ==============================================

void setup() {

  digitalWrite(RELE, RELE_OFF);
  pinMode(RELE, OUTPUT);

  for (byte i = 0; i < 3; i++) {

    digitalWrite(EN_PIN[i], HIGH);
    pinMode(EN_PIN[i], OUTPUT);

    digitalWrite(STEP_PIN[i], LOW);
    pinMode(STEP_PIN[i], OUTPUT);

    pinMode(DIR_PIN[i], OUTPUT);
  }

  pinMode(LIM_X, INPUT_PULLUP);
  pinMode(LIM_Y, INPUT_PULLUP);
  pinMode(SENSOR, INPUT_PULLUP);

  Serial.begin(115200);

  Serial.println(F("MATHBOT READY"));
  Serial.println(F("VERSION 3.0"));
  Serial.println(F("UNITS MM"));

  Serial.println(F("MAX X=237 Y=295 Z=48"));

  mostrarPosicion();
  mostrarLimites();
}

// ==============================================
// LOOP
// ==============================================

void loop() {

  // COMUNICACION CON DASHBOARD
  if (Serial.available()) {

    char c = Serial.read();

    // PARADA PRIORITARIA
    if (c == '!') {

      longitud = 0;
      descartar = true;

      detenerTodo();

    } else if (c == '\n' || c == '\r') {

      if (!descartar && longitud > 0) {

        buffer[longitud] = '\0';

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

        Serial.println(F("ERR BUFFER"));
      }
    }
  }

  // APAGADO AUTOMATICO DEL ELECTROIMAN
  if (iman &&
      millis() - inicioIman >= IMAN_MS) {

    if (automatico || modo != IDLE) {

      detenerTodo();

      Serial.println(F("ERR TIEMPO_IMAN_AGOTADO"));

    } else {

      apagarIman();

      Serial.println(F("EVENT IMAN_TIMEOUT"));
    }
  }

  // CONTROL NO BLOQUEANTE
  actualizarMovimiento();
  actualizarTransporte();
}