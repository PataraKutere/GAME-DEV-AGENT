"""Partition explicit multi-feature missions without discarding requirements.

The original mission remains authoritative. A batch is a scope for planning,
not proof of implementation or gameplay. No extra model calls for short tasks.
"""
import re

BULLET = re.compile(r"^\s*(?:[-*•]|\d+[.)])\s+")
BATCH_SIZE = 4
MAX_BATCHES = 8


def batches(idea):
    # Retain every line, including introductions, headings and continuations.
    # Do not partition short tasks, or infer requirements from prose.
    lines = idea.splitlines(keepends=True)
    starts = [i for i, line in enumerate(lines) if BULLET.match(line)]
    if len(starts) <= 6:
        return [idea]
    if len(starts) > MAX_BATCHES * BATCH_SIZE:
        raise ValueError("Explicit mission exceeds 32 feature lines; separate into more than one mission rather than silently dropping requirements")
    edges = [0] + starts[BATCH_SIZE::BATCH_SIZE] + [len(lines)]
    return ["".join(lines[a:b]) for a, b in zip(edges, edges[1:])]


def planning_scope(idea, parts, index, completed):
    if len(parts) == 1:
        return idea
    titles = [str(item["task"]["title"])[:100] for item in completed
              if item.get("status") == "static_pass"]
    return (
        "Plan ONLY the current ordered feature batch. Preserve the full mission's "
        "constraints, existing code, and previous batches. Do not repeat completed "
        "tasks. The complete mission is context, not permission to implement future "
        "batches in this planning call.\n"
        f"Batch {index + 1}/{len(parts)}:\n{parts[index]}\n"
        f"Previously committed task titles (static verification only): {titles}\n"
        f"Complete original mission:\n{idea}"
    )
