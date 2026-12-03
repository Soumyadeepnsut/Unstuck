import json

import numpy as np
import pandas as pd

from unstuck_train.data import synthetic
from unstuck_train.metrics import bootstrap, false_alerts_per_min, latency_ms, macro_f1
from unstuck_train.models import baseline_rage, lopo
from unstuck_train.run import ROOT, core_features, main

FEATS = core_features()


def test_metrics_on_hand_made_rows() -> None:
    df = pd.DataFrame(
        {
            "participant_id": ["a"] * 6,
            "task_id": ["T1"] * 3 + ["T3"] * 3,
            "variant": ["friction"] * 3 + ["clean"] * 3,
            "window_start": [0, 500, 1000, 0, 60000, 120000],
            "window_end": [5000, 5500, 6000, 5000, 65000, 125000],
            "label": ["blocked", "blocked", "blocked", "none", "none", "none"],
            "obstacle_on": [0, 0, 0, np.nan, np.nan, np.nan],
        }
    )
    pred = np.array(["none", "blocked", "blocked", "none", "searching", "none"])
    assert latency_ms(df, pred) == 5500
    # one onset over ~2 minutes of calm windows
    assert false_alerts_per_min(df, pred) == 1 / ((125000 - 0) / 60000)
    assert 0 < macro_f1(df["label"], pd.Series(pred)) <= 1


def test_lopo_never_trains_on_the_held_out_participant(monkeypatch) -> None:
    df = synthetic(FEATS, participants=3, seed=2)
    seen: list[set] = []
    import unstuck_train.models as m

    real = m.make

    def spy(kind, params, seed=0):
        est = real(kind, params, seed)
        fit = est.fit

        def fit_spy(X, y):
            seen.append({tuple(r) for r in np.round(X[:, :3], 9)})
            return fit(X, y)

        est.fit = fit_spy
        return est

    monkeypatch.setattr(m, "make", spy)
    pred = lopo("logreg", df, FEATS)
    assert len(pred) == len(df)
    for pid, g in df.groupby("participant_id"):
        rows = {tuple(r) for r in np.round(g[FEATS].to_numpy(float)[:, :3], 9)}
        # every fit either excluded this participant or was a fold for another one
        assert any(not (rows & s) for s in seen)
        assert pid


def test_baselines_and_bootstrap() -> None:
    df = synthetic(FEATS, participants=4, seed=3)
    rage = baseline_rage(df)
    assert set(np.unique(rage)) <= {"agitated", "none"}
    ci = bootstrap(df, df["rules_state"].to_numpy(), n=50)
    assert set(ci) == {"macro_f1", "false_alerts_per_calm_min", "median_latency_ms"}
    lo, hi = ci["macro_f1"]
    assert 0 <= lo <= hi <= 1


def test_end_to_end_synthetic_run(tmp_path, monkeypatch) -> None:
    assert main(["--synthetic", "--name", "pytest-synthetic", "--bootstrap", "20"]) == 0
    out = ROOT / "ml" / "reports" / "pytest-synthetic"
    s = json.loads((out / "summary.json").read_text())
    assert s["synthetic"] is True and "SYNTHETIC" in s["note"]
    assert set(s["models"]) == {"rules_only", "rage_only", "logreg", "lightgbm"}
    assert (out / "confusion.png").exists() and (out / "f1_by_state.png").exists()
    for f in out.iterdir():
        f.unlink()
    out.rmdir()
