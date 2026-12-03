# ml/extract

Turns the study export into labelled feature rows, using the same `extractFeatures` as the browser
(`packages/core/src/features.ts`). Output goes to `data/` (gitignored) — never commit it.

```sh
# 1. export (admin token from the server's environment)
curl -H "Authorization: Bearer $ADMIN_TOKEN" "$API_URL/admin/export" > data/export.jsonl

# 2. data-quality report: duration, events and labels per participant, missing batches,
#    gaps while visible, tasks without on/off, labels without a matching mark in the stream
npm run check -w @unstuck/extract -- ../../data/export.jsonl

# 3. windows: 5 s every 500 ms, each with the 30 s of history the live ring buffer would have
npm run extract -w @unstuck/extract -- ../../data/export.jsonl ../../data/features.csv
```

`features.csv` has `participant_id, task_id, variant, pointer_type, window_start, window_end,
label, flag` followed by the features listed in `docs/DESIGN.md` §7. Windows dropped for review
(a stuck press in a clean task) go to `features.flagged.csv`.

Labelling follows the brief §6; see `src/label.ts`. Two choices the brief leaves open:
windows of a friction task that are entirely before `friction_on` or after `friction_off` are
dropped (not labelled `none`); and for T5 a window is `blocked` until "Use saved address" has been
pressed 3 times since `friction_on`, then `agitated`.
