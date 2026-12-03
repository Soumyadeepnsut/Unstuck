"""Leave-one-participant-out evaluation with tuning on inner folds only.

Models: logistic regression (baseline) and LightGBM multiclass (<= 200 trees, depth <= 4,
balanced class weights). Baselines without training: Unstuck rules-only (replayed engine state from
ml/extract) and rage-click-only (rage_clusters > 0 -> agitated).
"""

import itertools
import warnings

import lightgbm as lgb
import numpy as np
import pandas as pd
from sklearn.linear_model import LogisticRegression
from sklearn.model_selection import GroupKFold, LeaveOneGroupOut
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler

from .metrics import macro_f1

LGB_GRID = {
    "n_estimators": [100, 200],
    "learning_rate": [0.05, 0.1],
    "num_leaves": [7, 15],
}
LOGREG_GRID = {"C": [0.1, 1.0, 10.0]}


def make(kind: str, params: dict, seed: int = 0):
    if kind == "lightgbm":
        return lgb.LGBMClassifier(
            objective="multiclass",
            max_depth=4,
            min_child_samples=10,
            class_weight="balanced",
            random_state=seed,
            verbose=-1,
            **params,
        )
    return make_pipeline(
        StandardScaler(),
        LogisticRegression(max_iter=2000, class_weight="balanced", **params),
    )


def grid(kind: str) -> list[dict]:
    g = LGB_GRID if kind == "lightgbm" else LOGREG_GRID
    return [dict(zip(g, v, strict=True)) for v in itertools.product(*g.values())]


def tune(kind: str, X: np.ndarray, y: np.ndarray, groups: np.ndarray, seed: int = 0) -> dict:
    """Pick params by mean macro F1 over GroupKFold on the given (training) participants."""
    n = len(np.unique(groups))
    params = grid(kind)
    if n < 2:
        return params[0]
    folds = list(GroupKFold(n_splits=min(3, n)).split(X, y, groups))
    best, best_score = params[0], -1.0
    for p in params:
        scores = []
        for tr, va in folds:
            m = make(kind, p, seed).fit(X[tr], y[tr])
            scores.append(macro_f1(pd.Series(y[va]), pd.Series(m.predict(X[va]))))
        s = float(np.nanmean(scores))
        if s > best_score:
            best, best_score = p, s
    return best


def lopo(kind: str, df: pd.DataFrame, features: list[str], seed: int = 0) -> np.ndarray:
    """Out-of-fold predictions: each participant predicted by a model that never saw them."""
    X = df[features].to_numpy(float)
    y = df["label"].to_numpy()
    g = df["participant_id"].to_numpy()
    pred = np.empty(len(df), dtype=object)
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        for tr, te in LeaveOneGroupOut().split(X, y, g):
            p = tune(kind, X[tr], y[tr], g[tr], seed)
            pred[te] = make(kind, p, seed).fit(X[tr], y[tr]).predict(X[te])
    return pred


def baseline_rules(df: pd.DataFrame) -> np.ndarray:
    return df["rules_state"].fillna("none").to_numpy()


def baseline_rage(df: pd.DataFrame) -> np.ndarray:
    return np.where(df["rage_clusters"] > 0, "agitated", "none")


def fit_final(kind: str, df: pd.DataFrame, features: list[str], seed: int = 0):
    X = df[features].to_numpy(float)
    y = df["label"].to_numpy()
    g = df["participant_id"].to_numpy()
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        p = tune(kind, X, y, g, seed)
        return make(kind, p, seed).fit(X, y), p
