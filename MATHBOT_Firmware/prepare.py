"""Build preparation for Marlin 2.1.3. GPL-3.0-or-later; see upstream COPYING."""
from __future__ import annotations
import argparse, datetime, hashlib, json, math, pathlib, re, subprocess, sys

ROOT = pathlib.Path(__file__).resolve().parent
WORK = ROOT / ".work" / "marlin"
COMMIT = "1f3bcf236341b088251353026ab3757dd101e4d4"
AXES = "xyz"

def run(*args, cwd=None):
    subprocess.run(args, cwd=cwd, check=True)

def valid_profile(path):
    raw = path.read_bytes()
    p = json.loads(raw.decode("utf-8"))
    def require(condition, message):
        if not condition: raise ValueError(message)
    require(p["schema"] == 1 and p["machine"] == "MATHBOT-XYZ", "identidad")
    require(p["firmware"] == {"release": "2.1.3", "commit": COMMIT}, "versión")
    require(p["drivers"]["type"] == "DRV8825" and p["aux"] == {"enabled": False}, "drivers o auxiliares")
    def num(value, positive=False):
        require(type(value) in (int, float) and math.isfinite(value), "número finito requerido")
        require(not positive or value > 0, "valor positivo requerido")
    for axis in AXES:
        a = p["calibration"]["axes"][axis]
        for k in ("steps_per_mm", "max_feed_mm_s", "max_accel_mm_s2", "travel_mm"): num(a[k], True)
        require(a["home_direction"] in (-1, 1) and type(a["home_direction"]) is int, "dirección de homing")
        require(type(a["invert_direction"]) is bool and type(a["endstop_inverting"]) is bool, "polaridades")
        num(p["calibration"]["homing_feed_mm_min"][axis], True)
        require(p["calibration"]["homing_feed_mm_min"][axis] <= a["max_feed_mm_s"] * 60, "homing superior a velocidad máxima")
        require(type(p["drivers"]["microsteps"][axis]) is int and p["drivers"]["microsteps"][axis] in (1,2,4,8,16,32), "microsteps")
        require(float(a["travel_mm"]).is_integer(), "recorrido entero requerido por Marlin")
        require(float(a["max_accel_mm_s2"]).is_integer(), "aceleración entera requerida por Marlin")
        for k in ("vref_v", "rsense_ohm"): num(p["drivers"][k][axis], True)
        for k in ("origin_mm", "magnet_offset_mm", "sensor_offset_mm"): num(p["calibration"]["work"][k][axis])
    for k in ("pen_contact_z_mm", "safe_z_mm"): num(p["calibration"]["work"][k])
    work=p["calibration"]["work"]
    require(0 <= work["pen_contact_z_mm"] <= work["safe_z_mm"] <= p["calibration"]["axes"]["z"]["travel_mm"], "alturas de trabajo")
    for axis in AXES: require(0 <= work["origin_mm"][axis] <= p["calibration"]["axes"][axis]["travel_mm"], "origen fuera de recorrido")
    require(all(isinstance(p["review"][k], str) and p["review"][k].strip() for k in ("operator", "date", "evidence")), "revisión incompleta")
    datetime.date.fromisoformat(p["review"]["date"])
    return p, hashlib.sha256(raw).hexdigest()

def replace_define(text, name, value):
    pattern = rf"(?m)^[ \t]*(?://)?#define[ \t]+{re.escape(name)}(?:[ \t]+[^\r\n]*)?$"
    text, count = re.subn(pattern, f"#define {name} {value}", text, count=1)
    if count != 1: raise RuntimeError("Configuración no encontrada: " + name)
    return text

def prepare(profile=None):
    p, digest = valid_profile(profile) if profile else (None, "UNVALIDATED")
    expected = ROOT.resolve() / ".work" / "marlin"
    if WORK.resolve() != expected: raise RuntimeError("Directorio de trabajo enlazado fuera de la carpeta prevista")
    if not (WORK / ".git").exists():
        WORK.parent.mkdir(parents=True, exist_ok=True)
        run("git", "clone", "--no-checkout", "https://github.com/MarlinFirmware/Marlin.git", str(WORK))
    top = pathlib.Path(subprocess.check_output(["git","rev-parse","--show-toplevel"],cwd=WORK,text=True).strip()).resolve()
    origin = subprocess.check_output(["git","remote","get-url","origin"],cwd=WORK,text=True).strip()
    if top != expected or origin != "https://github.com/MarlinFirmware/Marlin.git": raise RuntimeError("Checkout o remoto inesperado; no se modificará")
    present = subprocess.run(["git","cat-file","-e",COMMIT+"^{commit}"],cwd=WORK,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL).returncode == 0
    if not present: run("git", "fetch", "--depth", "1", "origin", COMMIT, cwd=WORK)
    run("git", "checkout", "--detach", "-f", COMMIT, cwd=WORK)
    run("git", "reset", "--hard", COMMIT, cwd=WORK)
    ini_path = WORK / "ini" / "avr.ini"
    ini = ini_path.read_text(encoding="utf8")
    needle = "platform          = atmelavr@~4.0.1"
    if needle not in ini: raise RuntimeError("Configuración AVR upstream inesperada")
    ini = ini.replace(needle, "platform          = atmelavr@4.0.1\nplatform_packages = platformio/framework-arduino-avr@5.1.0\n                    platformio/toolchain-atmelavr@1.70300.191015", 1)
    ini_path.write_text(ini,encoding="utf8",newline="\n")
    conf_path = WORK / "Marlin" / "Configuration.h"
    adv_path = WORK / "Marlin" / "Configuration_adv.h"
    c, a = conf_path.read_text(encoding="utf8"), adv_path.read_text(encoding="utf8")
    vals = {"BAUDRATE":"115200", "CUSTOM_MACHINE_NAME":'"MATHBOT-XYZ"', "EXTRUDERS":"0", "TEMP_SENSOR_0":"0", "TEMP_SENSOR_BED":"0", "X_DRIVER_TYPE":"DRV8825", "Y_DRIVER_TYPE":"DRV8825", "Z_DRIVER_TYPE":"DRV8825", "NO_MOTION_BEFORE_HOMING":"", "HOME_AFTER_DEACTIVATE":"", "INCH_MODE_SUPPORT":"", "Z_CLEARANCE_FOR_HOMING":"0"}
    axes = p["calibration"]["axes"] if p else {x:{"steps_per_mm":1,"max_feed_mm_s":1,"max_accel_mm_s2":1,"travel_mm":1,"home_direction":-1,"invert_direction":False,"endstop_inverting":False} for x in AXES}
    for axis in AXES:
        v=axes[axis]; u=axis.upper()
        vals[u+"_HOME_DIR"] = str(v["home_direction"])
        vals["INVERT_"+u+"_DIR"] = str(v["invert_direction"]).lower()
        vals[u+"_MIN_ENDSTOP_HIT_STATE"] = "LOW" if v["endstop_inverting"] else "HIGH"
        vals[u+"_MAX_ENDSTOP_HIT_STATE"] = "LOW" if v["endstop_inverting"] else "HIGH"
        vals[u+"_MAX_POS"] = str(int(v["travel_mm"]))
        if axis in "xy": vals[u+"_BED_SIZE"] = str(int(v["travel_mm"]))
    for name,key in (("DEFAULT_AXIS_STEPS_PER_UNIT","steps_per_mm"),("DEFAULT_MAX_FEEDRATE","max_feed_mm_s"),("DEFAULT_MAX_ACCELERATION","max_accel_mm_s2")):
        vals[name] = "{ " + ", ".join(str(int(axes[x][key])) if key=="max_accel_mm_s2" else str(axes[x][key]) for x in AXES) + " }"
    vals["HOMING_FEEDRATE_MM_M"] = "{ " + ", ".join(str(p["calibration"]["homing_feed_mm_min"][x]) if p else "60" for x in AXES) + " }"
    for k,v in vals.items(): c=replace_define(c,k,v)
    for k in ("EMERGENCY_PARSER","CNC_COORDINATE_SYSTEMS"): a=replace_define(a,k,"")
    a=replace_define(a,"AXIS_RELATIVE_MODES","{ false, false, false }")
    conf_path.write_text(c,encoding="utf8",newline="\n"); adv_path.write_text(a,encoding="utf8",newline="\n")
    cpp = WORK / "Marlin" / "src" / "gcode" / "gcode.cpp"
    text = cpp.read_text(encoding="utf8")
    marker = "  // Handle a known command or reply \"unknown command\""
    guard = f'''  // MATHBOT: fail-closed command allowlist (profile digest is generated at build time).
  const bool diagnostic = parser.command_letter == 'M' && (parser.codenum == 115 || parser.codenum == 114 || parser.codenum == 119 || parser.codenum == 400 || parser.codenum == 112 || parser.codenum == 790);
  const bool motion = {1 if p else 0} && parser.command_letter == 'G' && (parser.codenum == 0 || parser.codenum == 1 || parser.codenum == 21 || parser.codenum == 28 || parser.codenum == 90 || parser.codenum == 91 || (parser.codenum == 92 && parser.subcode <= 1));
  if (motion && parser.codenum == 28) {{
    for (char letter = 'A'; letter <= 'Z'; ++letter)
      if (letter != 'X' && letter != 'Y' && letter != 'Z' && parser.seen(letter)) {{
        SERIAL_ERROR_MSG("MATHBOT parametro G28 bloqueado"); if (!no_ok) queue.ok_to_send(); return;
      }}
  }}
  if (!diagnostic && !motion) {{ SERIAL_ERROR_MSG("MATHBOT comando bloqueado"); if (!no_ok) queue.ok_to_send(); return; }}
  if (parser.command_letter == 'M' && parser.codenum == 790) {{
    SERIAL_ECHOLNPGM("MATHBOT:1 PROFILE:{digest} MOTION:{1 if p else 0} AUX:0");
    if (!no_ok) queue.ok_to_send();
    return;
  }}

'''
    if marker not in text: raise RuntimeError("Despacho upstream desconocido")
    cpp.write_text(text.replace(marker, guard+marker, 1), encoding="utf8",newline="\n")
    print(f"Preparado: PROFILE={digest} MOTION={1 if p else 0} AUX=0")
    return digest

if __name__ == "__main__":
    ap=argparse.ArgumentParser(); ap.add_argument("--profile",type=pathlib.Path); args=ap.parse_args()
    try: prepare(args.profile)
    except (AssertionError,KeyError,ValueError,TypeError,UnicodeError,subprocess.CalledProcessError) as e:
        print(f"ERROR: perfil o preparación inválida: {e}",file=sys.stderr); sys.exit(1)
