"""Read a regular attendance grid using glyphs selected from that same photo."""

from io import BytesIO
from typing import Literal
from PIL import Image
import numpy as np
from pydantic import Field
from .engine import Label, Schema


class Grid(Schema):
    revision: int
    employees: list[Label] = Field(min_length=1, max_length=100)
    # Centers of first/last glyphs in top row, then first/last in bottom row.
    corners: tuple[tuple[int, int], tuple[int, int], tuple[int, int], tuple[int, int]]
    middle_offset: int = Field(default=0, ge=-100, le=100)
    samples: dict[Literal["日", "白", "夜", "休", "年"], tuple[int, int]]
    radius: int = Field(default=10, ge=6, le=32)


def read_grid(content, grid, days):
    if len(grid.samples) < 2 or len(set(grid.employees)) != len(grid.employees):
        raise ValueError("请核对考勤行号和班次样字")
    with Image.open(BytesIO(content)) as source:
        if source.width * source.height > 25000000:
            raise ValueError("请先裁剪考勤区域")
        w, h = source.size
        gray = np.asarray(source.convert("L"), dtype=np.float32)
    tl, tr, bl, br = np.asarray(grid.corners, dtype=float)
    r = grid.radius
    margin = max(3, r // 2)
    patches = []
    boxes = []
    for left, right in zip(
        np.linspace(tl, bl, len(grid.employees)),
        np.linspace(tr, br, len(grid.employees)),
    ):
        centers = np.linspace(left, right, days)
        centers[:, 0] += grid.middle_offset * (1 - np.linspace(-1, 1, days) ** 2)
        for x, y in np.rint(centers).astype(int):
            x, y = int(x), int(y)
            d = r + margin
            if not d <= x <= w - d or not d <= y <= h - d:
                raise ValueError("考勤格超出图片")
            patches.append(gray[y - d : y + d, x - d : x + d])
            boxes.append([x - d, y - d, x + d, y + d])
    marks = list(grid.samples)
    best = []
    for row, col in grid.samples.values():
        if not 1 <= row <= len(grid.employees) or not 1 <= col <= days:
            raise ValueError("班次样字位置无效")
        glyph = patches[(row - 1) * days + col - 1][margin:-margin, margin:-margin]
        best.append(glyph)
    # Compare local ink patterns across small alignment offsets. An ambiguous match
    # stays unresolved, even when an Excel row would suggest a plausible value.
    templates = np.stack(best).reshape(len(marks), -1)
    templates = templates.mean(axis=1, keepdims=True) - templates
    templates /= np.maximum(np.linalg.norm(templates, axis=1, keepdims=True), 1)
    results = []
    for i, patch in enumerate(patches):
        window = np.lib.stride_tricks.sliding_window_view(
            patch, (2 * r, 2 * r)
        ).reshape(-1, 4 * r * r)
        window = window.mean(axis=1, keepdims=True) - window
        norm = np.maximum(np.linalg.norm(window, axis=1, keepdims=True), 1)
        scores = ((np.einsum("ij,kj->ik", window, templates)) / norm).max(axis=0)
        top, second = np.argsort(scores)[-2:][::-1]
        mark = (
            marks[top]
            if scores[top] >= 0.45 and scores[top] - scores[second] >= 0.035
            else "?"
        )
        results.append(
            dict(
                employee=grid.employees[i // days],
                day=i % days + 1,
                mark=mark,
                box=boxes[i],
                score=round(float(scores[top]), 3),
            )
        )
    return results
