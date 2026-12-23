"""Local face detection & smoothed tracking for ReelEditorAI (CutCraft).

Uses OpenCV Haar cascade (zero external model downloads, works offline on CPU).
Outputs JSON to stdout with normalized [0..1] face tracks grouped by horizontal lane:
  {
    "ok": true,
    "faces": [
      { "speaker": "A", "track": [{ "time": 0.0, "x": 0.5, "y": 0.4, "w": 0.18, "h": 0.3 }] }
    ]
  }
Never fabricates face positions — returns empty faces list if none detected.
"""

from __future__ import annotations

import json
import os
import sys

os.environ.setdefault("OPENBLAS_NUM_THREADS", "1")
os.environ.setdefault("OMP_NUM_THREADS", "1")


def smooth_points(points: list[dict[str, float]], alpha: float = 0.35) -> list[dict[str, float]]:
    if len(points) <= 1:
        return points
    out = [points[0].copy()]
    for p in points[1:]:
        prev = out[-1]
        out.append(
            {
                "time": p["time"],
                "x": round(alpha * p["x"] + (1.0 - alpha) * prev["x"], 4),
                "y": round(alpha * p["y"] + (1.0 - alpha) * prev["y"], 4),
                "w": round(alpha * p["w"] + (1.0 - alpha) * prev["w"], 4),
                "h": round(alpha * p["h"] + (1.0 - alpha) * prev["h"], 4),
            }
        )
    return out


def main() -> None:
    if len(sys.argv) < 2:
        print(json.dumps({"ok": False, "error": "Usage: faceTrack.py <video_path> [sample_fps]"}))
        sys.exit(1)

    video_path = sys.argv[1]
    sample_fps = float(sys.argv[2]) if len(sys.argv) >= 3 else 1.0
    sample_fps = max(0.25, min(3.0, sample_fps))

    try:
        import cv2
    except Exception as exc:
        print(json.dumps({"ok": False, "error": f"opencv-python unavailable: {exc}"}))
        sys.exit(0)

    cap = cv2.VideoCapture(video_path)
    if not cap.isOpened():
        print(json.dumps({"ok": False, "error": f"Could not open video: {video_path}"}))
        sys.exit(0)

    fps = cap.get(cv2.CAP_PROP_FPS) or 30.0
    total_frames = int(cap.get(cv2.CAP_PROP_FRAME_COUNT) or 0)
    step = max(1, int(round(fps / sample_fps)))
    cascade_path = cv2.data.haarcascades + "haarcascade_frontalface_default.xml"
    cascade = cv2.CascadeClassifier(cascade_path)

    raw_left: list[dict[str, float]] = []
    raw_right: list[dict[str, float]] = []
    raw_single: list[dict[str, float]] = []

    frame_idx = 0
    max_samples = 90
    samples_taken = 0

    while samples_taken < max_samples:
        cap.set(cv2.CAP_PROP_POS_FRAMES, frame_idx)
        ok, frame = cap.read()
        if not ok:
            break

        h, w = frame.shape[:2]
        if w <= 0 or h <= 0:
            frame_idx += step
            continue

        # Downscale for low memory and fast CPU detection
        target_w = min(640, w)
        scale = target_w / float(w)
        small = cv2.resize(frame, (target_w, max(1, int(h * scale))))
        gray = cv2.cvtColor(small, cv2.COLOR_BGR2GRAY)
        detections = cascade.detectMultiScale(
            gray,
            scaleFactor=1.15,
            minNeighbors=5,
            minSize=(36, 36),
        )

        t = round(frame_idx / fps, 2)
        if len(detections) > 0:
            # Normalize and sort largest-first
            norm = []
            sw, sh = float(small.shape[1]), float(small.shape[0])
            for (fx, fy, fw, fh) in detections:
                cx = max(0.0, min(1.0, (fx + fw * 0.5) / sw))
                cy = max(0.0, min(1.0, (fy + fh * 0.5) / sh))
                nw = max(0.0, min(1.0, fw / sw))
                nh = max(0.0, min(1.0, fh / sh))
                norm.append({"time": t, "x": round(cx, 4), "y": round(cy, 4), "w": round(nw, 4), "h": round(nh, 4)})
            norm.sort(key=lambda d: d["w"] * d["h"], reverse=True)

            if len(norm) >= 2:
                pair = sorted(norm[:2], key=lambda d: d["x"])
                raw_left.append(pair[0])
                raw_right.append(pair[1])
            else:
                one = norm[0]
                raw_single.append(one)
                if one["x"] < 0.45:
                    raw_left.append(one)
                elif one["x"] > 0.55:
                    raw_right.append(one)

        samples_taken += 1
        frame_idx += step
        if total_frames > 0 and frame_idx >= total_frames:
            break

    cap.release()

    faces = []
    if len(raw_left) >= 2 and len(raw_right) >= 2:
        faces.append({"speaker": "Left", "track": smooth_points(raw_left)})
        faces.append({"speaker": "Right", "track": smooth_points(raw_right)})
    elif len(raw_single) >= 1:
        faces.append({"speaker": "A", "track": smooth_points(raw_single)})
    elif len(raw_left) >= 1:
        faces.append({"speaker": "Left", "track": smooth_points(raw_left)})
    elif len(raw_right) >= 1:
        faces.append({"speaker": "Right", "track": smooth_points(raw_right)})

    print(json.dumps({"ok": True, "faces": faces}))


if __name__ == "__main__":
    main()
