import json, pathlib, subprocess, sys, tempfile, unittest
ROOT=pathlib.Path(__file__).resolve().parents[1]
class ProfileChecks(unittest.TestCase):
    def test_incomplete_profile_rejected_even_python_optimized(self):
        p=subprocess.run([sys.executable,"-O",str(ROOT/"prepare.py"),"--profile",str(ROOT/"profile.example.json")],capture_output=True,text=True)
        self.assertNotEqual(p.returncode,0)
    def test_aux_and_invalid_feed_rejected(self):
        sys.path.insert(0,str(ROOT))
        from prepare import valid_profile
        p=json.loads((ROOT/"profile.example.json").read_text(encoding="utf8"))
        p["aux"]["enabled"]=True
        with tempfile.TemporaryDirectory() as d:
            path=pathlib.Path(d)/"p.json"; path.write_text(json.dumps(p),encoding="utf8")
            with self.assertRaises((ValueError,TypeError,KeyError)): valid_profile(path)
    def test_optimized_python_rejects_inconsistent_homing_speed(self):
        subprocess.run([sys.executable,str(ROOT/"tests"/"make_synthetic.py")],check=True,capture_output=True)
        p=json.loads((ROOT/".work"/"synthetic-do-not-flash.json").read_text(encoding="utf8"))
        p["calibration"]["homing_feed_mm_min"]["x"]=999999
        with tempfile.TemporaryDirectory() as d:
            path=pathlib.Path(d)/"bad.json"
            path.write_text(json.dumps(p),encoding="utf8")
            r=subprocess.run([sys.executable,"-O",str(ROOT/"prepare.py"),"--profile",str(path)],capture_output=True,text=True)
            self.assertNotEqual(r.returncode,0)
            self.assertIn("homing superior",r.stderr)
if __name__=="__main__": unittest.main()
