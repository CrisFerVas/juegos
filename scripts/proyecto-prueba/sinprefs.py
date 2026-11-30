# Quita las preferencias del navegador de prueba de la copia (al restaurarla no deben cambiar el tema ni la configuración).
import json, os, zipfile
d = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'out')
src, dst = os.path.join(d, 'raw.zip'), os.path.join(d, 'PlanMark-proyecto-de-prueba.zip')
zin = zipfile.ZipFile(src)
assert zin.testzip() is None
with zipfile.ZipFile(dst, 'w', zipfile.ZIP_STORED) as zout:
    for info in zin.infolist():
        data = zin.read(info.filename)
        if info.filename == 'datos.json':
            snap = json.loads(data)
            snap['prefs'] = None
            data = json.dumps(snap, ensure_ascii=False).encode()
        zout.writestr(info.filename, data)
print(dst, round(os.path.getsize(dst) / 1e6, 1), 'MB')
