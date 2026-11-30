"""Face pipeline: YuNet detection -> quality gate -> liveness -> SFace embedding -> cosine matching.

Implements section 5 of the project document. All functions here are synchronous / CPU bound and
are called from FastAPI through a thread pool.
"""
from __future__ import annotations

import base64
import logging
import threading
from collections import deque
from dataclasses import dataclass, field

import cv2
import numpy as np

from .. import config

log = logging.getLogger("faceattend.vision")


# ------------------------------------------------------------------ image helpers

def decode_image(data: str) -> np.ndarray | None:
    """data URL / base64 JPEG -> BGR image."""
    if not data:
        return None
    if "," in data[:100]:
        data = data.split(",", 1)[1]
    try:
        buf = np.frombuffer(base64.b64decode(data), dtype=np.uint8)
        img = cv2.imdecode(buf, cv2.IMREAD_COLOR)
    except Exception:
        return None
    if img is None:
        return None
    h, w = img.shape[:2]
    if w > 960:  # keep detection fast
        scale = 960 / w
        img = cv2.resize(img, (960, int(h * scale)))
    return img


def to_thumbnail(img: np.ndarray, size: int = 96) -> str:
    thumb = cv2.resize(img, (size, size))
    ok, jpg = cv2.imencode(".jpg", thumb, [cv2.IMWRITE_JPEG_QUALITY, 80])
    return "data:image/jpeg;base64," + base64.b64encode(jpg.tobytes()).decode() if ok else ""


# ------------------------------------------------------------------ data classes

@dataclass
class Face:
    raw: np.ndarray            # YuNet row (15 floats)
    box: list[int]             # x, y, w, h
    score: float
    landmarks: np.ndarray      # 5x2
    yaw: float = 0.0           # normalised nose offset (approx -1..1)
    pitch: float = 0.0
    quality_ok: bool = True
    hint: str | None = None
    blur: float = 0.0
    brightness: float = 0.0

    @property
    def pose_label(self) -> str:
        if self.yaw > 0.15:
            return "left"
        if self.yaw < -0.15:
            return "right"
        if self.pitch < 0.35:
            return "up"
        if self.pitch > 0.85:
            return "down"
        return "straight"


@dataclass
class Analysis:
    faces: list[Face] = field(default_factory=list)
    primary: Face | None = None
    hint: str | None = None
    width: int = 0
    height: int = 0


# ------------------------------------------------------------------ engine

class FaceEngine:
    def __init__(self) -> None:
        self.lock = threading.Lock()
        self.detector = None
        self.recognizer = None
        self.antispoof = None
        self.ready = False
        self.error: str | None = None
        self._input_size = (0, 0)

    def load(self) -> None:
        try:
            self.detector = cv2.FaceDetectorYN.create(str(config.DETECTOR_MODEL), "", (640, 480), 0.7, 0.3, 50)
            self.recognizer = cv2.FaceRecognizerSF.create(str(config.RECOGNIZER_MODEL), "")
            if config.ANTISPOOF_MODEL.exists():
                try:
                    import onnxruntime as ort

                    self.antispoof = ort.InferenceSession(str(config.ANTISPOOF_MODEL), providers=["CPUExecutionProvider"])
                    log.info("Loaded anti-spoof model %s", config.ANTISPOOF_MODEL)
                except Exception as e:  # optional model
                    log.warning("Anti-spoof model not loaded: %s", e)
            self.ready = True
        except Exception as e:
            self.error = f"Model load failed: {e}"
            log.exception("Model load failed")

    # -------- detection + quality
    def analyze(self, img: np.ndarray, settings: dict) -> Analysis:
        h, w = img.shape[:2]
        res = Analysis(width=w, height=h)
        with self.lock:
            if self._input_size != (w, h):
                self.detector.setInputSize((w, h))
                self._input_size = (w, h)
            self.detector.setScoreThreshold(float(settings.get("det_score", 0.8)))
            _, rows = self.detector.detect(img)
        if rows is None or len(rows) == 0:
            return res
        min_px = int(settings.get("min_face_px", 80))
        for row in rows:
            x, y, fw, fh = [int(v) for v in row[:4]]
            lm = row[4:14].reshape(5, 2)
            face = Face(raw=row, box=[x, y, fw, fh], score=float(row[14]), landmarks=lm)
            self._pose(face)
            res.faces.append(face)
        res.faces.sort(key=lambda f: f.box[2] * f.box[3], reverse=True)
        big = [f for f in res.faces if f.box[2] >= min_px]
        if len(big) >= 2 and big[1].box[2] > 0.7 * big[0].box[2]:
            res.hint = "One person at a time"
            return res
        primary = res.faces[0]
        res.primary = primary
        self._quality(img, primary, settings)
        res.hint = primary.hint
        return res

    @staticmethod
    def _pose(face: Face) -> None:
        re, le, nose = face.landmarks[0], face.landmarks[1], face.landmarks[2]
        eye_mid = (re + le) / 2
        eye_dist = max(float(np.linalg.norm(le - re)), 1.0)
        face.yaw = float((nose[0] - eye_mid[0]) / eye_dist)
        face.pitch = float((nose[1] - eye_mid[1]) / eye_dist)

    @staticmethod
    def _quality(img: np.ndarray, face: Face, settings: dict) -> None:
        x, y, w, h = face.box
        H, W = img.shape[:2]
        x0, y0, x1, y1 = max(x, 0), max(y, 0), min(x + w, W), min(y + h, H)
        crop = img[y0:y1, x0:x1]
        if crop.size == 0:
            face.quality_ok, face.hint = False, "Look at the camera"
            return
        gray = cv2.cvtColor(crop, cv2.COLOR_BGR2GRAY)
        face.blur = float(cv2.Laplacian(gray, cv2.CV_64F).var())
        face.brightness = float(gray.mean())
        if w < int(settings.get("min_face_px", 80)):
            face.quality_ok, face.hint = False, "Come closer"
        elif face.brightness < 50:
            face.quality_ok, face.hint = False, "Too dark"
        elif face.brightness > 215:
            face.quality_ok, face.hint = False, "Too bright"
        elif face.blur < float(settings.get("blur_min", 40)):
            face.quality_ok, face.hint = False, "Hold still"
        elif abs(face.yaw) > 0.45:
            face.quality_ok, face.hint = False, "Look straight"

    # -------- embedding
    def embed(self, img: np.ndarray, face: Face) -> tuple[np.ndarray, np.ndarray]:
        with self.lock:
            aligned = self.recognizer.alignCrop(img, face.raw)
            feat = self.recognizer.feature(aligned).flatten().astype(np.float32)
        n = np.linalg.norm(feat)
        return (feat / n if n > 0 else feat), aligned

    # -------- passive liveness (single frame)
    def texture_liveness(self, aligned: np.ndarray, img: np.ndarray | None = None, face: Face | None = None) -> float:
        """Returns 0..1. Uses an ONNX anti-spoof model if present, else a texture heuristic.

        Heuristic: printed photos are low in fine detail (low Laplacian energy) and screens show
        periodic moire peaks in the high-frequency spectrum. This is a basic check only; see doc
        section 5 'Liveness' for its limits.
        """
        if self.antispoof is not None and img is not None and face is not None:
            try:
                return self._model_liveness(img, face)
            except Exception:
                pass
        gray = cv2.cvtColor(aligned, cv2.COLOR_BGR2GRAY).astype(np.float32)
        lap = float(cv2.Laplacian(gray, cv2.CV_32F).var())
        detail = np.clip((lap - 15.0) / 120.0, 0.0, 1.0)
        f = np.fft.fftshift(np.abs(np.fft.fft2(gray - gray.mean())))
        c = f.shape[0] // 2
        yy, xx = np.ogrid[: f.shape[0], : f.shape[1]]
        r = np.sqrt((yy - c) ** 2 + (xx - c) ** 2)
        hf = f[r > c * 0.6]
        moire = float(hf.max() / (hf.mean() + 1e-6)) if hf.size else 0.0
        moire_pen = np.clip((moire - 18.0) / 30.0, 0.0, 0.6)
        hsv = cv2.cvtColor(aligned, cv2.COLOR_BGR2HSV)
        sat = float(hsv[..., 1].mean())
        sat_score = np.clip(sat / 60.0, 0.3, 1.0)
        return float(np.clip(0.75 * detail + 0.25 * sat_score - moire_pen, 0.0, 1.0))

    def _model_liveness(self, img: np.ndarray, face: Face) -> float:
        # MiniFASNet-style: expand box 2.7x, 80x80, output softmax where index 1 = real
        x, y, w, h = face.box
        cx, cy, s = x + w / 2, y + h / 2, max(w, h) * 2.7 / 2
        H, W = img.shape[:2]
        x0, y0, x1, y1 = int(max(cx - s, 0)), int(max(cy - s, 0)), int(min(cx + s, W)), int(min(cy + s, H))
        crop = cv2.resize(img[y0:y1, x0:x1], (80, 80)).astype(np.float32)
        inp = np.transpose(crop, (2, 0, 1))[None]
        out = self.antispoof.run(None, {self.antispoof.get_inputs()[0].name: inp})[0][0]
        e = np.exp(out - out.max())
        p = e / e.sum()
        return float(p[1]) if p.shape[0] > 1 else float(p[0])


engine = FaceEngine()


# ------------------------------------------------------------------ temporal liveness tracker

class MotionTracker:
    """Rejects perfectly still faces (photo on a stand). Natural faces always show micro-movement."""

    def __init__(self, n: int = 6) -> None:
        self.hist: deque = deque(maxlen=n)

    def update(self, face: Face) -> float:
        x, y, w, h = face.box
        norm = (face.landmarks - np.array([x, y])) / max(w, 1)
        self.hist.append(np.concatenate([[x / max(w, 1), y / max(w, 1), w], norm.flatten()]))
        if len(self.hist) < 3:
            return 1.0
        arr = np.array(self.hist)
        rel_motion = float(arr[:, 3:].std(axis=0).mean())   # non-rigid landmark motion
        box_motion = float(arr[:, :2].std(axis=0).mean())
        return float(np.clip((rel_motion * 400 + box_motion * 200), 0.0, 1.0))

    def reset(self) -> None:
        self.hist.clear()


# ------------------------------------------------------------------ in-memory matcher

class FaceIndex:
    def __init__(self) -> None:
        self.E = np.zeros((0, 128), dtype=np.float32)
        self.pids: list[str] = []
        self.lock = threading.Lock()

    def set(self, rows: list[tuple[str, np.ndarray]]) -> None:
        with self.lock:
            if rows:
                self.pids = [r[0] for r in rows]
                self.E = np.vstack([r[1] for r in rows]).astype(np.float32)
            else:
                self.pids, self.E = [], np.zeros((0, 128), dtype=np.float32)

    def match(self, q: np.ndarray, exclude: str | None = None) -> tuple[str | None, float, float]:
        """Returns (best_person_id, best_score, second_best_score)."""
        with self.lock:
            if not self.pids:
                return None, -1.0, -1.0
            sims = self.E @ q
            best: dict[str, float] = {}
            for pid, s in zip(self.pids, sims):
                if pid == exclude:
                    continue
                if s > best.get(pid, -2.0):
                    best[pid] = float(s)
        if not best:
            return None, -1.0, -1.0
        ranked = sorted(best.items(), key=lambda kv: kv[1], reverse=True)
        s2 = ranked[1][1] if len(ranked) > 1 else -1.0
        return ranked[0][0], ranked[0][1], s2

    def count(self) -> int:
        return len(self.pids)


index = FaceIndex()


def decide(pid: str | None, s1: float, s2: float, settings: dict) -> str | None:
    if pid and s1 >= float(settings["match_threshold"]) and (s1 - s2) >= float(settings["second_best_gap"]):
        return pid
    return None
