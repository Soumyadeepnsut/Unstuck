# Ethics and intended use

Unstuck reads how a person is interacting with a page (pointer movement, presses, scrolling, key
_categories_, focus and validity changes) and produces a short-lived reading such as "blocked: two
presses on a disabled Pay button". That reading has one legitimate purpose.

## Intended use

**Adapting the interface while it is in use**, so the page can help the person who is using it
right now: highlight what unlocks a disabled control, offer a hint, surface information they appear
to be looking for, or offer a way out.

Readings are momentary and in-memory. They describe an _interaction with an interface_, not a
person, and they are frequently wrong. Treat them as a cue to offer help, never as a fact about
someone.

## Prohibited uses

Unstuck must not be used, alone or combined with other data, to:

- identify, re-identify, fingerprint or authenticate people;
- monitor, evaluate, rank or score people at work or in education (e.g. employee productivity,
  exam proctoring, student engagement scoring);
- judge honesty, intent, deception or fraud risk;
- decide or adjust prices, offers, discounts, credit, insurance, eligibility or access to any
  service;
- infer health, disability, age, emotional or mental state of an individual for any decision about
  them;
- target advertising or persuasion at moments of difficulty.

If you need any of these, Unstuck is the wrong tool.

## Rules for interventions

Interventions triggered by a reading must be:

- **small** — a highlight, a hint, a link, a summary of information already on the page;
- **reversible and dismissible** — nothing the person has to undo;
- **non-blocking** — never a modal that stops the flow, never disabling or hiding controls;
- **stable** — never move or resize an element under the pointer or finger; reserve space or anchor
  overlays away from the pointer;
- **neutral** — never show discounts, urgency, scarcity or other offers in response to a reading;
- **the same for everyone in the same situation** — help depends on the interface state, not on who
  the person is.

## Regulation

Interaction-based detection of states such as frustration may fall under rules on emotion
recognition in some jurisdictions (for example the EU AI Act). Deployers are responsible for
checking which rules apply to their use and for meeting them. This document is not legal advice.

## Research use

The study site (`apps/lab`) collects labelled interaction data only with informed consent, under a
random participant id, with deletion on request. See `docs/PRIVACY.md` and
`docs/STUDY_PROTOCOL.md`.
