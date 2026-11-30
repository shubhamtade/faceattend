# PyInstaller spec — builds dist/faceattend-backend/faceattend-backend.exe (one-folder build)
# Run from backend/:  python -m PyInstaller faceattend_backend.spec --noconfirm
from pathlib import Path
from PyInstaller.utils.hooks import collect_submodules

root = Path(SPECPATH)
frontend_dist = root.parent / "frontend" / "dist"

datas = [
    (str(root / "models"), "models"),
    (str(root / "app" / "ai" / "knowledge"), "app/ai/knowledge"),
]
if frontend_dist.exists():
    datas.append((str(frontend_dist), "frontend_dist"))

hidden = (
    collect_submodules("uvicorn")
    + collect_submodules("app")
    + ["motor.motor_asyncio", "pymongo", "bson", "dns", "openpyxl", "reportlab", "tzdata", "websockets",
       "multipart", "python_multipart"]
)

a = Analysis(
    ["run.py"],
    pathex=[str(root)],
    datas=datas,
    hiddenimports=hidden,
    excludes=["tkinter", "matplotlib", "IPython", "pandas", "scipy", "torch", "tensorflow", "PyQt5", "PySide6"],
    noarchive=False,
)
pyz = PYZ(a.pure)
exe = EXE(pyz, a.scripts, [], exclude_binaries=True, name="faceattend-backend", console=True, upx=False)
coll = COLLECT(exe, a.binaries, a.datas, strip=False, upx=False, name="faceattend-backend")
