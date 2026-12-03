"""Unstuck training: leave-one-participant-out evaluation, baselines and export."""

CLASSES = ["none", "blocked", "searching", "hesitating", "agitated", "idle"]
STUCK = ["blocked", "searching", "hesitating", "agitated"]
META = [
    "participant_id",
    "task_id",
    "variant",
    "pointer_type",
    "window_start",
    "window_end",
    "label",
    "flag",
    "obstacle_on",
    "rules_state",
]
