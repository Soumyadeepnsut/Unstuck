# Model card: Unstuck stuck-state classifier

> Status: **not trained on study data yet.** Every figure below is `[TBD: measured in Phase 3]`
> until `ml/train` runs on the study export. Synthetic pipeline checks are not results and are
> not reported here.

## Model details

- **Type:** LightGBM multiclass gradient-boosted trees (≤ 200 trees per class, depth ≤ 4,
  balanced class weights); logistic regression as a baseline.
- **Format:** Unstuck's own JSON (`unstuck-gbdt-1` / `unstuck-logreg-1`), evaluated in the browser by
  `unstuck/model` (no runtime dependencies).
- **Input:** the 25 interaction features in `docs/DESIGN.md` §7, computed over a 5 s window with 30 s
  of history. No text, values, keys, URLs or identity.
- **Output:** probabilities for `none`, `blocked`, `searching`, `hesitating`, `agitated`, `idle`.
  In the browser they are blended with the rule scores (`max` per state by default).

## Intended use

Adapting an interface while it is in use: offer a hint, highlight what unlocks a control, offer a
way out. See `docs/ETHICS.md` for prohibited uses: no identification, no scoring of people at work or
in education, no fraud or honesty judgements, no pricing, offers, eligibility or access decisions.

## Training data

- **Source:** the Unstuck study (`docs/STUDY_PROTOCOL.md`). Six tasks on a fake shop, each shown in a
  friction or clean version, with counterbalancing.
- **Participants:** `[TBD: measured in Phase 3]`. Device / pointer mix: `[TBD: measured in Phase 3]`.
- **Labels:** the window rules in the brief §6 (`ml/extract/src/label.ts`). Labels describe the task
  situation the person was in, not their feelings.
- **External data:** none. The DUX dataset (Leppich et al., 2023) was considered as a desktop sanity
  check but is not used: the licence and location of its data files were not confirmed.

## Evaluation

Leave-one-participant-out, with tuning on inner folds only. 95% CIs come from resampling
participants.

| Model | Macro F1 | False alerts / calm minute | Median latency (ms) |
|---|---|---|---|
| Rules only | `[TBD: measured in Phase 3]` | `[TBD: measured in Phase 3]` | `[TBD: measured in Phase 3]` |
| Rage-click only | `[TBD: measured in Phase 3]` | `[TBD: measured in Phase 3]` | `[TBD: measured in Phase 3]` |
| Logistic regression | `[TBD: measured in Phase 3]` | `[TBD: measured in Phase 3]` | `[TBD: measured in Phase 3]` |
| LightGBM | `[TBD: measured in Phase 3]` | `[TBD: measured in Phase 3]` | `[TBD: measured in Phase 3]` |

Per-state results and the split by pointer type: `[TBD: measured in Phase 3]`
(`ml/reports/latest/summary.json`).

**Ship decision:** ship the model only if it beats rules-only on held-out participants at an equal
or lower false-alert rate; otherwise ship rules. `[TBD: measured in Phase 3]`

## Limitations

- Small study, one fake shop, scripted obstacles: real sites and real stakes differ.
- Labels come from the task design and the "I'm stuck" button, not from asking people how they felt.
- Touch and mouse behave differently, and results are reported per pointer type for that reason.
- Interaction-based detection may fall under emotion-recognition rules in some jurisdictions (for
  example the EU AI Act). Deployers must check.
