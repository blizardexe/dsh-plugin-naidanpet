"""Build the private-trial Naidan (奶蛋) rig parts from the supplied atlas.

Only Pillow + numpy are required. The source atlas is a white-background
JPEG; this script removes the matte, insets the silhouette, feathers it and
bleeds trusted interior colour into the boundary band, avoiding the pale
halo that white-background cut-outs otherwise show on dark themes.

Runtime paths live in assets/art/. Static fallback and thumbnails are captured
from the live Canvas QA afterwards (tools/qa-render.cjs).
"""
from __future__ import annotations

import json
from collections import deque
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter


ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "source-art" / "01_naidan_parts_atlas.jpg"
OUT = ROOT / "assets" / "art"

# Exact crop boxes from naidan_rig_spec.json's atlas_bbox_px values
# (left, top, right-exclusive, bottom-exclusive).
BOXES = {
    "body": (254, 39, 770, 627),
    "socket_l": (81, 662, 196, 776),
    "socket_r": (243, 661, 358, 776),
    "iris_l": (440, 675, 527, 762),
    "iris_r": (583, 675, 670, 762),
    "pupil_l": (754, 690, 812, 748),
    "pupil_r": (870, 689, 928, 748),
    "lid_l": (92, 813, 192, 875),
    "lid_r": (246, 813, 345, 875),
    "eye_arc_l": (432, 829, 533, 866),
    "eye_arc_r": (590, 829, 691, 866),
    "mouth_open": (609, 922, 706, 990),
    "mouth_closed": (318, 928, 414, 984),
}
THIN_STROKES = {"eye_arc_l", "eye_arc_r"}


def _flood_background(candidate: np.ndarray) -> np.ndarray:
    h, w = candidate.shape
    bg = np.zeros((h, w), dtype=bool)
    q: deque[tuple[int, int]] = deque()
    for x in range(w):
        for y in (0, h - 1):
            if candidate[y, x] and not bg[y, x]:
                bg[y, x] = True
                q.append((y, x))
    for y in range(h):
        for x in (0, w - 1):
            if candidate[y, x] and not bg[y, x]:
                bg[y, x] = True
                q.append((y, x))
    while q:
        y, x = q.popleft()
        for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            yy, xx = y + dy, x + dx
            if 0 <= yy < h and 0 <= xx < w and not bg[yy, xx] and candidate[yy, xx]:
                bg[yy, xx] = True
                q.append((yy, xx))
    return bg


def cutout(rgb: np.ndarray, *, thin: bool = False) -> np.ndarray:
    """Remove white background, inset, feather and bleed interior RGB."""
    h, w = rgb.shape[:2]
    diff = (255 - rgb.astype(np.int16)).max(axis=2)
    bg = _flood_background(diff < 25)
    solid = Image.fromarray(np.uint8(~bg) * 255)

    inset = 1 if thin else 2
    base = solid if thin else solid.filter(ImageFilter.MedianFilter(3))
    trusted = base.filter(ImageFilter.MinFilter(2 * inset + 1))
    alpha_img = trusted.filter(ImageFilter.GaussianBlur(0.55 if thin else 0.88))
    alpha = np.asarray(alpha_img, dtype=np.float32) / 255.0
    alpha = np.where(alpha < 0.035, 0.0, alpha)

    known = np.asarray(trusted, dtype=np.uint8) > 127
    filled = rgb.astype(np.float32).copy()
    # Colour bleed: never let the near-white boundary pixel's RGB survive in
    # the partially transparent band; pull in the nearest trusted interior.
    for _ in range(12):
        pending = (alpha > 0) & ~known
        if not pending.any():
            break
        total = np.zeros((h, w, 3), dtype=np.float32)
        count = np.zeros((h, w), dtype=np.float32)
        for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1), (1, 1), (1, -1), (-1, 1), (-1, -1)):
            sy = slice(max(0, -dy), min(h, h - dy))
            sx = slice(max(0, -dx), min(w, w - dx))
            ty = slice(max(0, dy), min(h, h + dy))
            tx = slice(max(0, dx), min(w, w + dx))
            nk = known[sy, sx]
            total[ty, tx] += filled[sy, sx] * nk[..., None]
            count[ty, tx] += nk
        fillable = pending & (count > 0)
        if not fillable.any():
            break
        filled[fillable] = total[fillable] / count[fillable, None]
        known = known | fillable

    out = np.zeros((h, w, 4), dtype=np.uint8)
    out[..., :3] = np.clip(filled, 0, 255).astype(np.uint8)
    out[..., 3] = np.clip(alpha * 255.0, 0, 255).astype(np.uint8)
    return out


def save_piece(atlas: Image.Image, name: str, box: tuple[int, int, int, int]) -> dict:
    piece = np.array(atlas.crop(box).convert("RGB"))
    # Pad all four sides so erosion works even where a hand-picked box touches
    # the silhouette (Pillow otherwise repeats the edge row).
    pad = 4
    padded = np.pad(piece, ((pad, pad), (pad, pad), (0, 0)), mode="constant", constant_values=255)
    rgba = cutout(padded, thin=name in THIN_STROKES)[pad:-pad, pad:-pad]
    image = Image.fromarray(rgba, "RGBA")
    image.save(OUT / f"{name}.png", optimize=True)
    ta = rgba[..., 3] > 16
    ys, xs = np.where(ta)
    return {
        "file": f"{name}.png",
        "width": image.width,
        "height": image.height,
        "pixels": int(ta.sum()),
        "opaqueBox": [int(xs.min()), int(ys.min()), int(xs.max()) + 1, int(ys.max()) + 1],
    }


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    atlas = Image.open(SRC)
    manifest = {"stage": {"width": 800, "height": 1040}, "pieces": {}}
    for name, box in BOXES.items():
        manifest["pieces"][name] = save_piece(atlas, name, box)
    (OUT / "pieces.json").write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    print("built", len(BOXES), "Naidan pieces")


if __name__ == "__main__":
    main()
