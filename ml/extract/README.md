# ml/extract

Node script: admin export JSONL → per-participant event streams → windowed feature rows
(5 s windows, 500 ms step), using `extractFeatures` from `packages/core`. Built in Phase 2.
Output goes to `data/` (gitignored).
