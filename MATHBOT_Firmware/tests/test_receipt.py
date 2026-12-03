import pathlib,sys,tempfile,unittest
sys.path.insert(0,str(pathlib.Path(__file__).resolve().parents[1]))
from receipt import validate_receipt,hex_contains
class ReceiptChecks(unittest.TestCase):
    def test_diagnostic_receipt_binds_mode_binary_and_locked_source(self):
        receipt={"mode":"diagnostic","profile_sha256":"UNVALIDATED","hex_sha256":"hex1","source_diff_sha256":"diff1","prepare_sha256":"prep1"}
        source="MATHBOT:1 PROFILE:UNVALIDATED MOTION:0 AUX:0\nconst bool motion = 0 &&"
        validate_receipt(receipt,"diagnostic","UNVALIDATED","hex1","diff1","prep1",source)
        for mode,profile,hexhash,text in [("reviewed","UNVALIDATED","hex1",source),("diagnostic","UNVALIDATED","altered",source),("diagnostic","UNVALIDATED","hex1",source.replace("motion = 0","motion = 1"))]:
            with self.assertRaises(ValueError): validate_receipt(receipt,mode,profile,hexhash,"diff1","prep1",text)
    def test_test_only_has_no_deployable_receipt(self):
        with self.assertRaises(ValueError): validate_receipt({},"diagnostic","UNVALIDATED","hex","diff","prep","")
    def test_hex_marker_and_checksum(self):
        payload=b"MATHBOT"
        def record(address,kind,data):
            raw=bytes([len(data),address>>8,address&255,kind])+data
            return ":"+(raw+bytes([(-sum(raw))%256])).hex().upper()+"\n"
        with tempfile.TemporaryDirectory() as d:
            path=pathlib.Path(d)/"firmware.hex"
            path.write_text(record(0,0,payload)+record(0,1,b""),encoding="ascii")
            self.assertTrue(hex_contains(path,"MATHBOT"))
            self.assertFalse(hex_contains(path,"OTHER"))
            path.write_text(":010000000000\n:00000001FF\n",encoding="ascii")
            with self.assertRaises(ValueError): hex_contains(path,"MATHBOT")
