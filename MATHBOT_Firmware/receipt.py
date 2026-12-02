"""Pure validation of a compilation receipt; never opens a serial port."""
def validate_receipt(receipt, mode, profile_hash, hex_hash, diff_hash, prepare_hash, source):
    expected={"mode":mode,"profile_sha256":profile_hash,"hex_sha256":hex_hash,"source_diff_sha256":diff_hash,"prepare_sha256":prepare_hash}
    if receipt != expected: raise ValueError("Perfil, código o binario cambió: recompilar y revisar")
    if mode=="diagnostic":
        if profile_hash!="UNVALIDATED" or "MATHBOT:1 PROFILE:UNVALIDATED MOTION:0 AUX:0" not in source or "const bool motion = 0 &&" not in source:
            raise ValueError("La fuente no es diagnóstico bloqueado")
    elif mode!="reviewed" or profile_hash=="UNVALIDATED":
        raise ValueError("Modo o perfil no desplegable")

def hex_contains(path, marker):
    """Check the actual flash bytes of a valid Intel HEX without executing it."""
    memory={}; base=0; eof=False
    for line in path.read_text(encoding="ascii").splitlines():
        if not line.startswith(":"): raise ValueError("HEX inválido")
        record=bytes.fromhex(line[1:])
        if len(record)<5 or record[0]+5!=len(record) or sum(record)%256: raise ValueError("Checksum HEX inválido")
        size=record[0]; address=int.from_bytes(record[1:3],"big"); kind=record[3]; data=record[4:4+size]
        if kind==0:
            for i,b in enumerate(data): memory[base+address+i]=b
        elif kind==1: eof=True; break
        elif kind==4: base=int.from_bytes(data,"big")<<16
        elif kind==2: base=int.from_bytes(data,"big")<<4
        elif kind not in (3,5): raise ValueError("Registro HEX no soportado")
    if not eof or not memory or max(memory)>0x3ffff: raise ValueError("HEX incompleto o fuera de flash")
    image=bytearray([255])*(max(memory)+1)
    for address,value in memory.items(): image[address]=value
    return marker.encode("ascii") in image
