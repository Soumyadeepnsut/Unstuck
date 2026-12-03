"""Metrics: per-state precision/recall/F1, macro F1, false alerts per calm minute, latency, and
participant-level bootstrap confidence intervals."""

import numpy as np
import pandas as pd
from sklearn.metrics import precision_recall_fscore_support

from . import CLASSES, STUCK


def per_state(y: pd.Series, pred: pd.Series) -> pd.DataFrame:
    p, r, f, n = precision_recall_fscore_support(y, pred, labels=CLASSES, zero_division=0)
    return pd.DataFrame({"precision": p, "recall": r, "f1": f, "support": n}, index=CLASSES)


def macro_f1(y: pd.Series, pred: pd.Series) -> float:
    """Macro F1 over none + the stuck states present (idle excluded: a pause, not a target)."""
    labels = ["none", *STUCK]
    _, _, f, n = precision_recall_fscore_support(y, pred, labels=labels, zero_division=0)
    present = [fi for fi, ni in zip(f, n, strict=True) if ni > 0]
    return float(np.mean(present)) if present else float("nan")


def false_alerts_per_min(df: pd.DataFrame, pred: pd.Series) -> float:
    """Alert onsets (not stuck -> stuck state) in clean-task windows labelled none, per minute."""
    d = df.assign(pred=np.asarray(pred))
    d = d[(d["variant"] == "clean") & (d["label"] == "none")]
    if d.empty:
        return float("nan")
    onsets, minutes = 0, 0.0
    for _, g in d.sort_values("window_end").groupby(["participant_id", "task_id"]):
        a = g["pred"].isin(STUCK).to_numpy()
        onsets += int(a[0]) + int(np.sum(a[1:] & ~a[:-1]))
        minutes += (g["window_end"].max() - g["window_start"].min()) / 60000
    return onsets / minutes if minutes else float("nan")


def latency_ms(df: pd.DataFrame, pred: pd.Series) -> float:
    """Median time from friction_on to the first window predicting the task's expected state."""
    d = df.assign(pred=np.asarray(pred))
    d = d[(d["variant"] == "friction") & d["obstacle_on"].notna()]
    lat = []
    for _, g in d.groupby(["participant_id", "task_id"]):
        expected = g.loc[g["label"].isin(STUCK), "label"]
        if expected.empty:
            continue
        on = g["obstacle_on"].iloc[0]
        hit = g[(g["window_end"] >= on) & (g["pred"] == expected.iloc[0])]
        if not hit.empty:
            lat.append(hit["window_end"].min() - on)
    return float(np.median(lat)) if lat else float("nan")


def summary(df: pd.DataFrame, pred) -> dict[str, float]:
    return {
        "macro_f1": macro_f1(df["label"], pd.Series(np.asarray(pred), index=df.index)),
        "false_alerts_per_calm_min": false_alerts_per_min(df, pred),
        "median_latency_ms": latency_ms(df, pred),
    }


def bootstrap(df: pd.DataFrame, pred, n: int = 1000, seed: int = 0) -> dict:
    """95% CIs of summary() by resampling participants with replacement."""
    rng = np.random.default_rng(seed)
    d = df.assign(_pred=np.asarray(pred))
    groups = dict(tuple(d.groupby("participant_id")))
    ids = list(groups)
    stats: dict[str, list[float]] = {}
    for _ in range(n):
        s = pd.concat([groups[i] for i in rng.choice(ids, len(ids))], ignore_index=True)
        for k, v in summary(s, s["_pred"]).items():
            stats.setdefault(k, []).append(v)
    out: dict = {}
    for k, vs in stats.items():
        a = np.asarray(vs, dtype=float)
        a = a[~np.isnan(a)]
        out[k] = [float(np.percentile(a, 2.5)), float(np.percentile(a, 97.5))] if a.size else None
    return out
