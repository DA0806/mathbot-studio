"""Prepare and compile; receipt identifies either diagnostic or reviewed profile."""
import argparse, hashlib, json, os, pathlib, subprocess, sys
import prepare
from receipt import hex_contains
ROOT = pathlib.Path(__file__).resolve().parent
WORK = ROOT / ".work" / "marlin"
RECEIPT = ROOT / ".work" / "receipt.json"
def digest(path): return hashlib.sha256(path.read_bytes()).hexdigest()
def source_digest(): return hashlib.sha256(subprocess.check_output(["git","diff","--binary","HEAD"],cwd=WORK)).hexdigest()
ap=argparse.ArgumentParser(); ap.add_argument("--profile",type=pathlib.Path); ap.add_argument("--test-only",action="store_true",help="Nunca crea recibo de despliegue"); args=ap.parse_args()
RECEIPT.unlink(missing_ok=True)
try:
    if args.profile:
        profile,_=prepare.valid_profile(args.profile)
        review=json.dumps(profile["review"],ensure_ascii=False).lower()
        if any(word in review for word in ("synthetic","sintético","test only","do not flash","no flashear")) and not args.test_only:
            raise ValueError("Perfil sintético: usar --test-only")
    prepared_hash=prepare.prepare(args.profile)
    env=os.environ.copy();env["PYTHONUTF8"]="1"
    subprocess.run([sys.executable,"-m","platformio","run","-e","mega2560"],cwd=WORK,env=env,check=True)
    if not args.test_only:
        h=prepare.valid_profile(args.profile)[1] if args.profile else "UNVALIDATED"
        if h != prepared_hash: raise ValueError("El perfil cambió durante la compilación")
        hexfile=WORK/".pio"/"build"/"mega2560"/"firmware.hex"
        mode="reviewed" if args.profile else "diagnostic"
        marker=f"MATHBOT:1 PROFILE:{h} MOTION:{1 if args.profile else 0} AUX:0"
        if not hex_contains(hexfile,marker): raise ValueError("HEX no contiene la identidad esperada")
        RECEIPT.write_text(json.dumps({"mode":mode,"profile_sha256":h,"hex_sha256":digest(hexfile),"source_diff_sha256":source_digest(),"prepare_sha256":digest(ROOT/"prepare.py")}),encoding="utf8")
        print(f"Compilación {mode}; subir sólo tras inspección y aprobación.")
except (Exception,KeyboardInterrupt) as e:
    RECEIPT.unlink(missing_ok=True)
    print(f"ERROR: {e}",file=sys.stderr);sys.exit(1)
