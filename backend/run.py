"""FaceAttend backend entry point (also the PyInstaller entry).

python run.py [--host 127.0.0.1] [--port 8000] [--mongo mongodb://127.0.0.1:27017]
"""
import argparse
import os
import sys

if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--host", default=os.environ.get("FA_HOST", "127.0.0.1"))
    ap.add_argument("--port", type=int, default=int(os.environ.get("FA_PORT", "8000")))
    ap.add_argument("--mongo", default=None)
    ap.add_argument("--data-dir", default=None)
    ap.add_argument("--reload", action="store_true")
    args = ap.parse_args()
    if args.mongo:
        os.environ["FA_MONGO_URI"] = args.mongo
    if args.data_dir:
        os.environ["FA_DATA_DIR"] = args.data_dir

    # load .env (NVIDIA_API_KEY etc.) if present next to this file / the exe
    base = os.path.dirname(sys.executable if getattr(sys, "frozen", False) else os.path.abspath(__file__))
    env_path = os.path.join(base, ".env")
    if os.path.exists(env_path):
        for line in open(env_path, encoding="utf-8"):
            line = line.strip()
            if line and not line.startswith("#") and "=" in line:
                k, v = line.split("=", 1)
                os.environ.setdefault(k.strip(), v.strip().strip('"'))

    import uvicorn

    if args.reload:
        uvicorn.run("app.main:app", host=args.host, port=args.port, reload=True)
    else:
        from app.main import app

        uvicorn.run(app, host=args.host, port=args.port, log_level="info")
