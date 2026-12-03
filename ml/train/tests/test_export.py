import json
import shutil
import subprocess
from pathlib import Path

import numpy as np
import pytest

from unstuck_train.data import synthetic
from unstuck_train.export import gbdt_json, logreg_json, proba, save
from unstuck_train.models import make
from unstuck_train.run import ROOT, core_features

FEATS = core_features()


@pytest.fixture(scope="module")
def data():
    df = synthetic(FEATS, participants=4, seed=1)
    return df[FEATS].to_numpy(float), df["label"].to_numpy()


@pytest.fixture(scope="module")
def models(data):
    X, y = data
    gb = make("lightgbm", {"n_estimators": 60, "learning_rate": 0.1, "num_leaves": 7}).fit(X, y)
    lr = make("logreg", {"C": 1.0}).fit(X, y)
    return {"gbdt": (gb, gbdt_json(gb, FEATS, X)), "logreg": (lr, logreg_json(lr, FEATS))}


def rows(n: int = 100, seed: int = 3) -> np.ndarray:
    rng = np.random.default_rng(seed)
    X = synthetic(FEATS, participants=2, seed=seed)[FEATS].to_numpy(float)
    return X[rng.choice(len(X), n, replace=False)]


def test_feature_list_matches_core() -> None:
    assert len(FEATS) == 25 and FEATS[0] == "speed_mean" and FEATS[-1] == "pointer_coarse"


@pytest.mark.parametrize("kind", ["gbdt", "logreg"])
def test_python_reference_matches_library(models, kind) -> None:
    model, j = models[kind]
    X = rows()
    ref = np.array([proba(j, x) for x in X])
    np.testing.assert_allclose(ref, model.predict_proba(X), atol=1e-9)
    assert j["features"] == FEATS
    if kind == "gbdt":
        assert len(j["trees"]) <= 200 * len(j["classes"])


@pytest.mark.skipif(shutil.which("npx") is None, reason="node not available")
@pytest.mark.parametrize("kind", ["gbdt", "logreg"])
def test_js_evaluator_reproduces_python(models, kind, tmp_path: Path) -> None:
    model, j = models[kind]
    X = rows()
    mp = save(j, tmp_path / "m.json")
    rp = tmp_path / "rows.json"
    rp.write_text(json.dumps(X.tolist()))
    helper = Path(__file__).with_name("js_predict.ts")
    out = subprocess.run(
        ["npx", "tsx", str(helper), str(mp), str(rp)],
        cwd=ROOT,
        capture_output=True,
        text=True,
        shell=shutil.which("npx").lower().endswith((".cmd", ".bat")),
        check=True,
    )
    js = np.array(json.loads(out.stdout))
    assert js.shape == (100, len(j["classes"]))
    np.testing.assert_allclose(js, model.predict_proba(X), atol=1e-6)
