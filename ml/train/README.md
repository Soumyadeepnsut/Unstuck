# ml/train

Python 3.11. Leave-one-participant-out (LOPO) evaluation of a logistic-regression baseline and a
LightGBM multiclass model (≤ 200 trees, depth ≤ 4, balanced class weights), with hyper-parameters
tuned only on inner folds of the training participants. Both are compared with two baselines over
the same windows: **Unstuck rules-only** (the engine replayed by `ml/extract`, column
`rules_state`) and **rage-click-only** (`rage_clusters > 0` → agitated).

```sh
cd ml/train
py -3.11 -m venv .venv            # python3.11 on macOS/Linux
.venv\Scripts\pip install -e ".[dev]"
.venv\Scripts\python -m unstuck_train.run ..\..\data\features.csv   # real study data
.venv\Scripts\python -m unstuck_train.run --synthetic               # pipeline check only
.venv\Scripts\python -m pytest -q
```

Outputs:

- `ml/reports/<name>/summary.json`: per model, the macro F1, false alerts per calm minute and
  median latency from `friction_on` to the first correct alert. Each has a 95% bootstrap CI
  (participants resampled), a split by pointer type, per-state precision/recall/F1 and the
  verdict.
- `ml/reports/<name>/confusion.png` and `f1_by_state.png`.
- `data/models/<name>/unstuck-gbdt.json` and `unstuck-logreg.json` (gitignored): models in
  Unstuck's own schemas, loaded in the browser with `unstuck/model`.

Synthetic runs are a pipeline check, not results; their reports are gitignored. The tests check
that the exported JSON reproduces the library's probabilities in Python (1e-9) and in the
browser evaluator (`packages/core/src/model.ts`, 1e-6 on 100 random rows).
