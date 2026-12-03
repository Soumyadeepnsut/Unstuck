"""Export trained models to Unstuck's own JSON schemas (read by packages/core/src/model.ts).

unstuck-gbdt-1:   trees as flat arrays; node i is a leaf when f[i] < 0, else go to l[i] when
                  x[f[i]] <= t[i], otherwise r[i]. Raw class score = base[k] + sum of leaf values
                  of the trees with class k; probabilities = softmax.
unstuck-logreg-1: standardisation (mean, scale) + multinomial weights and bias; softmax.
"""

import json
from datetime import UTC, datetime
from pathlib import Path

import lightgbm as lgb
import numpy as np
from sklearn.pipeline import Pipeline


def _flatten(tree: dict, k: int) -> dict:
    f: list[int] = []
    t: list[float] = []
    lft: list[int] = []
    rgt: list[int] = []
    v: list[float] = []

    def visit(node: dict) -> int:
        i = len(f)
        f.append(-1)
        t.append(0.0)
        lft.append(0)
        rgt.append(0)
        v.append(0.0)
        if "leaf_value" in node:
            v[i] = float(node["leaf_value"])
            return i
        if node.get("decision_type", "<=") != "<=":
            raise ValueError("only numeric <= splits are supported")
        f[i] = int(node["split_feature"])
        t[i] = float(node["threshold"])
        lft[i] = visit(node["left_child"])
        rgt[i] = visit(node["right_child"])
        return i

    visit(tree["tree_structure"])
    return {"class": k, "f": f, "t": t, "l": lft, "r": rgt, "v": v}


def gbdt_json(model: lgb.LGBMClassifier, features: list[str], X_ref: np.ndarray) -> dict:
    booster = model.booster_
    dump = booster.dump_model()
    K = len(model.classes_)
    trees = [_flatten(ti, i % K) for i, ti in enumerate(dump["tree_info"])]
    out = {
        "schema": "unstuck-gbdt-1",
        "version": datetime.now(UTC).strftime("%Y%m%dT%H%M%SZ"),
        "features": features,
        "classes": [str(c) for c in model.classes_],
        "base": [0.0] * K,
        "trees": trees,
    }
    # Any constant LightGBM folds into the raw score (e.g. init scores) is recovered as `base`.
    raw = booster.predict(X_ref[:1], raw_score=True).reshape(1, K)[0]
    out["base"] = [float(r - s) for r, s in zip(raw, raw_scores(out, X_ref[0]), strict=True)]
    return out


def logreg_json(pipe: Pipeline, features: list[str]) -> dict:
    scaler, lr = pipe[0], pipe[-1]
    W, b = lr.coef_, lr.intercept_
    if W.shape[0] == 1:  # binary: sklearn stores one row; expand to two softmax rows
        W = np.vstack([np.zeros_like(W[0]), W[0]])
        b = np.array([0.0, b[0]])
    return {
        "schema": "unstuck-logreg-1",
        "version": datetime.now(UTC).strftime("%Y%m%dT%H%M%SZ"),
        "features": features,
        "classes": [str(c) for c in lr.classes_],
        "mean": [float(x) for x in scaler.mean_],
        "scale": [float(x) for x in scaler.scale_],
        "weights": [[float(x) for x in row] for row in W],
        "bias": [float(x) for x in b],
    }


def raw_scores(m: dict, x: np.ndarray) -> list[float]:
    """Reference implementation of the JSON semantics (mirrors model.ts)."""
    if m["schema"] == "unstuck-logreg-1":
        z = (x - np.array(m["mean"])) / np.array(m["scale"])
        return list(np.array(m["weights"]) @ z + np.array(m["bias"]))
    s = list(m["base"])
    for tr in m["trees"]:
        i = 0
        while tr["f"][i] >= 0:
            i = tr["l"][i] if x[tr["f"][i]] <= tr["t"][i] else tr["r"][i]
        s[tr["class"]] += tr["v"][i]
    return s


def proba(m: dict, x: np.ndarray) -> np.ndarray:
    z = np.array(raw_scores(m, x))
    e = np.exp(z - z.max())
    return e / e.sum()


def save(m: dict, path: str | Path) -> Path:
    p = Path(path)
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_text(json.dumps(m, separators=(",", ":")))
    return p
