"""Evaluate and export.

    python -m unstuck_train.run ../../data/features.csv            # real study data
    python -m unstuck_train.run --synthetic                       # pipeline check only

Writes tables and plots to ml/reports/<name>/ and the exported models to data/models/ (models
trained on study data stay out of git until the owner decides to publish one).
"""

import argparse
import json
from pathlib import Path

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402
import numpy as np  # noqa: E402
import pandas as pd  # noqa: E402
from sklearn.metrics import confusion_matrix  # noqa: E402

from . import CLASSES  # noqa: E402
from .data import load, synthetic  # noqa: E402
from .export import gbdt_json, logreg_json, save  # noqa: E402
from .metrics import bootstrap, per_state, summary  # noqa: E402
from .models import baseline_rage, baseline_rules, fit_final, lopo  # noqa: E402

ROOT = Path(__file__).resolve().parents[3]
FEATURES_TS = ROOT / "packages" / "core" / "src" / "features.ts"


def core_features() -> list[str]:
    """Feature names in the order the browser computes them (parsed from features.ts)."""
    src = FEATURES_TS.read_text(encoding="utf8")
    block = src[src.index("export const FEATURES = [") : src.index("] as const")]
    return [ln.split("'")[1] for ln in block.splitlines() if ln.strip().startswith("'")]


def evaluate(df: pd.DataFrame, features: list[str], boot: int, seed: int) -> dict:
    preds = {
        "rules_only": baseline_rules(df),
        "rage_only": baseline_rage(df),
        "logreg": lopo("logreg", df, features, seed),
        "lightgbm": lopo("lightgbm", df, features, seed),
    }
    results: dict = {}
    for name, p in preds.items():
        r = {"overall": summary(df, p), "ci95": bootstrap(df, p, n=boot, seed=seed)}
        r["by_pointer"] = {
            pt: summary(g, p[g.index.to_numpy()]) for pt, g in df.groupby("pointer_type")
        }
        r["per_state"] = per_state(df["label"], pd.Series(p, index=df.index)).round(4).to_dict()
        results[name] = r
    return {"results": results, "preds": preds}


def verdict(results: dict) -> str:
    m, r = results["lightgbm"]["overall"], results["rules_only"]["overall"]
    lr = results["logreg"]["overall"]
    best = "lightgbm" if m["macro_f1"] >= lr["macro_f1"] else "logreg"
    b = results[best]["overall"]
    ok = b["macro_f1"] > r["macro_f1"] and (
        b["false_alerts_per_calm_min"] <= r["false_alerts_per_calm_min"]
    )
    if ok:
        return (
            f"{best} beats rules-only on held-out participants (macro F1 {b['macro_f1']:.3f} vs "
            f"{r['macro_f1']:.3f}) at an equal or lower false-alert rate "
            f"({b['false_alerts_per_calm_min']:.3f} vs {r['false_alerts_per_calm_min']:.3f} per "
            "calm minute). Consider shipping the model blended with rules."
        )
    return (
        f"No model beats rules-only at an equal or lower false-alert rate (best: {best}, macro F1 "
        f"{b['macro_f1']:.3f} vs rules {r['macro_f1']:.3f}; false alerts "
        f"{b['false_alerts_per_calm_min']:.3f} vs {r['false_alerts_per_calm_min']:.3f} per calm "
        "minute). Recommendation: ship rules only."
    )


def plots(df: pd.DataFrame, out: Path, ev: dict) -> None:
    names = list(ev["preds"])
    fig, axes = plt.subplots(1, len(names), figsize=(4.2 * len(names), 4))
    for ax, n in zip(axes, names, strict=True):
        cm = confusion_matrix(df["label"], ev["preds"][n], labels=CLASSES, normalize="true")
        ax.imshow(cm, vmin=0, vmax=1, cmap="Blues")
        ax.set_title(n)
        ax.set_xticks(range(len(CLASSES)), CLASSES, rotation=45, ha="right", fontsize=8)
        ax.set_yticks(range(len(CLASSES)), CLASSES, fontsize=8)
        ax.set_xlabel("predicted")
    axes[0].set_ylabel("label")
    fig.tight_layout()
    fig.savefig(out / "confusion.png", dpi=120)
    plt.close(fig)

    fig, ax = plt.subplots(figsize=(7, 3.5))
    states = ["blocked", "searching", "hesitating", "agitated"]
    w = 0.8 / len(names)
    for i, n in enumerate(names):
        f1 = [ev["results"][n]["per_state"]["f1"][s] for s in states]
        ax.bar(np.arange(len(states)) + i * w, f1, w, label=n)
    ax.set_xticks(np.arange(len(states)) + 0.4 - w / 2, states)
    ax.set_ylim(0, 1)
    ax.set_ylabel("F1 (held-out participants)")
    ax.legend(fontsize=8)
    fig.tight_layout()
    fig.savefig(out / "f1_by_state.png", dpi=120)
    plt.close(fig)


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("features_csv", nargs="?")
    ap.add_argument("--synthetic", action="store_true")
    ap.add_argument("--name", default=None)
    ap.add_argument("--bootstrap", type=int, default=1000)
    ap.add_argument("--seed", type=int, default=0)
    a = ap.parse_args(argv)

    feats = core_features()
    if a.synthetic:
        df, name = synthetic(feats, seed=a.seed), a.name or "synthetic"
    else:
        if not a.features_csv:
            ap.error("give a features CSV or --synthetic")
        df, file_feats = load(a.features_csv)
        if file_feats != feats:
            raise SystemExit("features in the CSV differ from packages/core/src/features.ts")
        name = a.name or "latest"
    out = ROOT / "ml" / "reports" / name
    out.mkdir(parents=True, exist_ok=True)

    ev = evaluate(df, feats, a.bootstrap, a.seed)
    v = verdict(ev["results"])
    meta = {
        "synthetic": a.synthetic,
        "note": "SYNTHETIC DATA: pipeline check only, not results." if a.synthetic else "",
        "participants": int(df["participant_id"].nunique()),
        "windows": int(len(df)),
        "label_counts": df["label"].value_counts().to_dict(),
        "pointer_types": df.groupby("pointer_type")["participant_id"].nunique().to_dict(),
        "verdict": v,
    }
    (out / "summary.json").write_text(json.dumps({**meta, "models": ev["results"]}, indent=2))
    plots(df, out, ev)

    models_dir = ROOT / "data" / "models" / name
    X = df[feats].to_numpy(float)
    gb, gp = fit_final("lightgbm", df, feats, a.seed)
    lr, lp = fit_final("logreg", df, feats, a.seed)
    save(gbdt_json(gb, feats, X), models_dir / "unstuck-gbdt.json")
    save(logreg_json(lr, feats), models_dir / "unstuck-logreg.json")
    print(json.dumps({k: v["overall"] for k, v in ev["results"].items()}, indent=2))
    print(v)
    print(f"reports: {out}\nmodels:  {models_dir} (gitignored)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
