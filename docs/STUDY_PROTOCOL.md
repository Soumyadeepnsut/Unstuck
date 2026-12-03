# Study protocol

Collects labelled interaction data to tune and evaluate Unstuck. Runs on the study site
(`apps/lab`) against the backend (`server/`).

## Purpose

To learn which interaction patterns go with getting stuck in a checkout, so that a web page can
offer help in the moment. The data is used only to build and evaluate Unstuck's rules and model.
It is never used to identify, score or judge participants.

## Who can take part

Adults (18+) who can use a web browser on a phone, tablet or computer. Participation is voluntary
and unpaid unless stated otherwise by the study organiser.

## Procedure (about 10–15 minutes)

1. **Consent** (text below). Nothing is recorded before the participant agrees.
2. **Device check**: the site reads the device class (phone/tablet/desktop), pointer type
   (touch/mouse) and window size. Nothing else.
3. **Six short tasks** on a fake shop called "Basket". No real purchase is made and no real
   personal details are needed: the site provides a made-up address to type.
   Each task is shown in a *friction* version (with a deliberate obstacle) or a *clean* version.
   The server assigns versions from a counterbalancing table so that, across participants, every
   task appears equally often in both versions. The order of tasks is randomised.
4. After each task, one question: *"Overall, how difficult or easy was this task?"*
   (Single Ease Question, 1 = very difficult … 7 = very easy).
5. A floating **"I'm stuck"** button is available throughout. Pressing it records the time only.
6. Each task times out after 3 minutes; a **Skip** button appears after 2 minutes.
7. **Final screen** shows the participant id, which is needed to delete the data later.

| Task | Goal shown | Friction version | Clean version | `friction_on` | `friction_off` |
|---|---|---|---|---|---|
| T1 Terms gate | Buy the item in your cart | Pay disabled until a terms checkbox below the fold is ticked | Checkbox next to Pay | first press on disabled Pay, or 3 s after Pay is in view | Pay enabled |
| T2 PIN code | Add a delivery address | PIN field rejects a valid code containing a space; error "Invalid input" | Spaces stripped automatically | first rejection | valid PIN accepted |
| T3 Returns | Find how many days you have to return this shirt | Return window inside a collapsed footer accordion | Shown under the price | task start | return window revealed |
| T4 Delivery plan | Pick the cheapest delivery option | Two near-identical plans; fee only shown on the final step | Fees shown on both plans | task start | plan selected after fee visible |
| T5 Saved address | Use your saved address | Button gives no feedback for 3 s, then works | Instant | first press | address applied |
| T6 Size change | Change the size of the item in your cart | Size control is an unlabeled icon | Labelled "Change size" button | task start | size changed |

In clean versions the same moments are marked (`clean_on` / `clean_off`) so windows can be
compared; they are never labelled as stuck.

## What is recorded

Exactly what `docs/PRIVACY.md` lists for the recorder: pointer positions and timings, presses,
pointer type, scrolling, key **categories** (letter, backspace, delete, enter, tab, navigation —
never which key), focus changes, form validity changes, element roles and states, visibility,
window size and zoom, and the task events above. Plus per task: version, completed or not,
duration, the 1–7 rating, and the times of "I'm stuck" presses.

**Not recorded:** names, emails, what is typed (not even into the fake address form), which keys are
pressed, IP addresses, cookies, screenshots or screen recordings.

## Storage, retention and deletion

- Data is stored in a Postgres database (Neon) under a random participant id.
- The server does not log IP addresses.
- Retention: `[TBD by project owner]`.
- Deletion: on the final screen, or later by emailing the study organiser the participant id, or
  via `DELETE /lab/participants/{id}`. All events, labels and results for that id are removed.
- Raw study data is never committed to the source repository.
- Published results contain only aggregate numbers.

## Consent text (shown on the study site)

> **Help us make checkouts less frustrating**
>
> You will do six short tasks in a fake online shop. Some tasks contain a deliberate obstacle.
> There is no right or wrong way to behave — just do what you would normally do.
>
> **What we record:** how the pointer or finger moves, where and when you press, scrolling, which
> *kind* of key you press (for example "a letter" or "backspace", never which one), and your
> answers to a short rating question after each task.
>
> **What we never record:** what you type, your name, email, IP address, or screenshots.
>
> Your data is stored under a random id that is shown at the end. Keep it if you might want your
> data deleted. Data is kept for `[TBD by project owner]` and used only to improve the Unstuck
> open-source library. You can stop at any time by closing the page; data from tasks you completed
> is kept unless you ask for deletion.
>
> ☐ I am 18 or older and agree to take part.

## Labelling rules for training windows

See the project brief §6, implemented in `ml/extract`:

- window fully inside `[friction_on, friction_off]` of a friction task → that task's expected state
  (T5: `blocked` before the first repeated press, `agitated` after 3+ presses);
- window inside a clean task with no stuck-button press within ±5 s → `none`;
- window containing a stuck-button press → the task's expected state if it is a friction task,
  else dropped and flagged for review;
- window where the page is hidden or there was no input for ≥ 15 s → `idle`;
- windows straddling `friction_on` or `friction_off` → dropped.
