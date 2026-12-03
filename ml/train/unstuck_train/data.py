"""Loading ml/extract output, and a clearly marked synthetic dataset for pipeline tests."""

from pathlib import Path

import numpy as np
import pandas as pd

from . import CLASSES, META, STUCK


def load(path: str | Path) -> tuple[pd.DataFrame, list[str]]:
    df = pd.read_csv(path)
    features = [c for c in df.columns if c not in META]
    df = df[df["label"].isin(CLASSES)].reset_index(drop=True)
    df["rules_state"] = df["rules_state"].fillna("none")
    return df, features


SIGNAL = {
    "blocked": ["disabled_presses", "dead_share", "field_rejections"],
    "searching": ["scroll_reversals", "revisits", "scroll_travel"],
    "hesitating": ["dwell_primary_ms", "since_progress_ms", "option_toggles"],
    "agitated": ["rage_clusters", "flips_per_s", "backspace_share"],
    "idle": ["idle_fraction"],
}


def synthetic(features: list[str], participants: int = 12, seed: int = 0) -> pd.DataFrame:
    """SYNTHETIC rows shaped like the extract CSV. For testing the pipeline only: never report
    numbers computed from it as results."""
    rng = np.random.default_rng(seed)
    idx = {f: i for i, f in enumerate(features)}
    tasks = [("T1", "blocked"), ("T3", "searching"), ("T4", "hesitating"), ("T5", "agitated")]
    rows = []
    for p in range(participants):
        pid = f"synthetic-{p:02d}"
        coarse = p % 3 == 0
        t = 0.0
        for k, (task, state) in enumerate(tasks):
            friction = (p + k) % 2 == 0
            on = t + 5000.0 if friction else None
            for w in range(60):
                start = t + w * 500.0
                label = state if friction and 10 <= w < 45 else "none"
                if rng.random() < 0.04:
                    label = "idle"
                x = np.abs(rng.normal(0, 0.6, len(features)))
                for f in SIGNAL.get(label, []):
                    if f in idx:
                        x[idx[f]] += rng.normal(2.0, 0.8)
                if "pointer_coarse" in idx:
                    x[idx["pointer_coarse"]] = float(coarse)
                    x[idx["pointer_fine"]] = float(not coarse)
                rule = label if label != "none" and rng.random() < 0.55 else "none"
                if label == "none" and rng.random() < 0.02:
                    rule = str(rng.choice(STUCK))
                rows.append(
                    {
                        "participant_id": pid,
                        "task_id": task,
                        "variant": "friction" if friction else "clean",
                        "pointer_type": "coarse" if coarse else "fine",
                        "window_start": start,
                        "window_end": start + 5000,
                        "label": label,
                        "flag": "",
                        "obstacle_on": on,
                        "rules_state": rule,
                        **{f: float(x[i]) for i, f in enumerate(features)},
                    }
                )
            t += 60 * 500.0 + 10000
    return pd.DataFrame(rows)
