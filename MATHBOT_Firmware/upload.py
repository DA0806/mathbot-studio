"""Deliberately separate explicit upload gate; never run unattended."""
import argparse, hashlib, json, os, pathlib, re, subprocess, sys
import prepare
from receipt import validate_receipt, hex_contains
ROOT=pathlib.Path(__file__).resolve().parent
WORK=ROOT/".work"/"marlin"
def digest(p): return hashlib.sha256(p.read_bytes()).hexdigest()
ap=argparse.ArgumentParser()
mode=ap.add_mutually_exclusive_group(required=True)
mode.add_argument("--profile",type=pathlib.Path)
mode.add_argument("--diagnostic-only",action="store_true")
ap.add_argument("--port",required=True);args=ap.parse_args()
try:
    if not re.fullmatch(r"COM[1-9][0-9]*",args.port.upper()): raise ValueError("Elegir puerto COM explícito")
    profile_hash="UNVALIDATED"
    if args.profile:
        profile,profile_hash=prepare.valid_profile(args.profile)
        if any(word in json.dumps(profile["review"],ensure_ascii=False).lower() for word in ("synthetic","sintético","test only","do not flash","no flashear")): raise ValueError("Perfil de prueba no desplegable")
    hexfile=WORK/".pio"/"build"/"mega2560"/"firmware.hex"
    def verify():
        current_hash=prepare.valid_profile(args.profile)[1] if args.profile else "UNVALIDATED"
        receipt=json.loads((ROOT/".work"/"receipt.json").read_text(encoding="utf8"))
        expected_work=ROOT.resolve()/".work"/"marlin"
        if WORK.resolve()!=expected_work: raise ValueError("Ruta de trabajo inesperada")
        top=pathlib.Path(subprocess.check_output(["git","rev-parse","--show-toplevel"],cwd=WORK,text=True).strip()).resolve()
        origin=subprocess.check_output(["git","remote","get-url","origin"],cwd=WORK,text=True).strip()
        commit=subprocess.check_output(["git","rev-parse","HEAD"],cwd=WORK,text=True).strip()
        if top!=expected_work or origin!="https://github.com/MarlinFirmware/Marlin.git" or commit!=prepare.COMMIT: raise ValueError("Checkout inesperado")
        diff=hashlib.sha256(subprocess.check_output(["git","diff","--binary","HEAD"],cwd=WORK)).hexdigest()
        expected_mode="diagnostic" if args.diagnostic_only else "reviewed"
        if current_hash != profile_hash: raise ValueError("Perfil cambió")
        dispatch=(WORK/"Marlin"/"src"/"gcode"/"gcode.cpp").read_text(encoding="utf8")
        validate_receipt(receipt,expected_mode,current_hash,digest(hexfile),diff,digest(ROOT/"prepare.py"),dispatch)
        marker=f"MATHBOT:1 PROFILE:{current_hash} MOTION:{0 if args.diagnostic_only else 1} AUX:0"
        if not hex_contains(hexfile,marker): raise ValueError("HEX no contiene identidad esperada")
    verify()
    print("ATENCIÓN: se escribirá firmware en",args.port.upper(),"con perfil",profile_hash)
    phrase="AUTORIZO DIAGNOSTICO MATHBOT" if args.diagnostic_only else "AUTORIZO FLASHEAR MATHBOT"
    if input(f"Escribe exactamente {phrase}: ") != phrase: raise ValueError("No autorizado")
    verify()
    core=pathlib.Path(os.environ.get("PLATFORMIO_CORE_DIR",pathlib.Path.home()/".platformio"))
    tool=core/"packages"/"tool-avrdude"
    exe=tool/"avrdude.exe"; config=tool/"avrdude.conf"
    if not exe.is_file() or not config.is_file(): raise ValueError("Instala avrdude con setup.cmd")
    subprocess.run([str(exe),"-C",str(config),"-p","atmega2560","-c","wiring","-P",args.port.upper(),"-b","115200","-D","-U",f"flash:w:{hexfile}:i"],cwd=WORK,check=True)
except (Exception,KeyboardInterrupt) as e:
    print(f"Carga bloqueada: {e}",file=sys.stderr);sys.exit(1)
