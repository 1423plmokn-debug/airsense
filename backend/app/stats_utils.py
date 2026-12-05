"""Pure statistical helper functions shared across analytics and AI context builders."""

from __future__ import annotations

import math
from typing import Any

import numpy as np


def compute_metric_stats(
    values: list[float], include_std: bool = True
) -> dict[str, float | None]:
    """Compute min, max, avg, and optional std for a non-empty numeric list."""
    if not values:
        base: dict[str, float | None] = {"min": None, "max": None, "avg": None}
        if include_std:
            base["std"] = None
        return base

    arr = np.asarray(values, dtype=float)
    result: dict[str, float | None] = {
        "min": round(float(np.min(arr)), 3),
        "max": round(float(np.max(arr)), 3),
        "avg": round(float(np.mean(arr)), 3),
    }
    if include_std:
        result["std"] = round(float(np.std(arr)), 3)
    return result


def compute_pearson_correlation(xs: list[float], ys: list[float]) -> dict[str, Any]:
    """Compute Pearson correlation r and strength classification with insufficient_data guard."""
    sample_count = len(xs)
    if sample_count < 5:
        return {"r": None, "samples": sample_count, "strength": "insufficient_data"}

    arr_x = np.asarray(xs, dtype=float)
    arr_y = np.asarray(ys, dtype=float)
    if float(np.std(arr_x)) == 0.0 or float(np.std(arr_y)) == 0.0:
        return {"r": None, "samples": sample_count, "strength": "insufficient_data"}

    r_val = float(np.corrcoef(arr_x, arr_y)[0, 1])
    if not math.isfinite(r_val):
        return {"r": None, "samples": sample_count, "strength": "insufficient_data"}

    abs_r = abs(r_val)
    if abs_r < 0.3:
        strength = "weak"
    elif abs_r < 0.6:
        strength = "moderate"
    else:
        strength = "strong"

    return {
        "r": round(r_val, 4),
        "samples": sample_count,
        "strength": strength,
    }
