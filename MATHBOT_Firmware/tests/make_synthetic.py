"""TEST ONLY. Fake values are never measurements and must never be flashed."""
import json,pathlib
root=pathlib.Path(__file__).resolve().parents[1]
p=json.loads((root/"profile.example.json").read_text(encoding="utf8"))
for k in "xyz":
    p["calibration"]["axes"][k]={"steps_per_mm":80,"max_feed_mm_s":10,"max_accel_mm_s2":100,"travel_mm":100,"home_direction":1 if k=="x" else -1,"invert_direction":False,"endstop_inverting":True}
    p["calibration"]["homing_feed_mm_min"][k]=60
    for field in ("microsteps","vref_v","rsense_ohm"):p["drivers"][field][k]={"microsteps":16,"vref_v":0.5,"rsense_ohm":0.1}[field]
    for field in ("origin_mm","magnet_offset_mm","sensor_offset_mm"):p["calibration"]["work"][field][k]=0
p["calibration"]["work"]["pen_contact_z_mm"]=10
p["calibration"]["work"]["safe_z_mm"]=30
p["review"]={"operator":"TEST ONLY","date":"2026-01-01","evidence":"SYNTHETIC DO NOT FLASH"}
target=root/".work"/"synthetic-do-not-flash.json"
target.parent.mkdir(parents=True,exist_ok=True)
target.write_text(json.dumps(p,indent=2),encoding="utf8")
print(target)
