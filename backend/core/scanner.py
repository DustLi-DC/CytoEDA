"""Grid bookkeeping and post-hoc budget checks. No search or model execution."""
from collections import Counter
from dataclasses import dataclass
from itertools import islice

from .numeric_inputs import count, nonnegative


def _axis(values):
    axis = tuple(nonnegative(v, "axis") for v in islice(values, 16))
    if not 1 <= len(axis) <= 15 or any(b <= a for a, b in zip(axis, axis[1:])):
        raise ValueError("axes must have 1 to 15 strictly increasing values")
    return axis


def grid_points(xs, ys):
    """Return x,y tuples in row-major order with x varying fastest."""
    x, y = _axis(xs), _axis(ys)
    return tuple((u, v) for v in y for u in x)


def audit_grid(xs, ys, records):
    """One final label per coordinate. Missing data are never counted as passes."""
    grid = dict.fromkeys(grid_points(xs, ys), "MISSING")
    for x, y, label in records:
        key = nonnegative(x, "x"), nonnegative(y, "y")
        if key not in grid or grid[key] != "MISSING":
            raise ValueError("unknown or duplicate point")
        if label not in {"PASS", "FAIL", "NON_STEADY", "CANCELLED", "ERROR", "UNASSIGNABLE"}:
            raise ValueError("invalid status")
        grid[key] = label
    counts = Counter(grid.values())
    valid = counts["PASS"] + counts["FAIL"]
    return {
        "points": [(x, y, status) for (x, y), status in grid.items()],
        "counts": dict(counts), "valid": valid, "planned": len(grid),
        "pass_fraction_valid": counts["PASS"] / valid if valid else None,
    }


@dataclass(frozen=True)
class BudgetRecord:
    algorithm_id: str
    seed: int
    budget: int
    evaluations: int
    status: str


def audit_budget(a: BudgetRecord, b: BudgetRecord):
    """Compare two recorded runs only. The greedy baseline is not a budgeted run."""
    for r in (a, b):
        count(r.seed, "seed")
        count(r.budget, "budget", 1)
        count(r.evaluations, "evaluations")
        if not r.algorithm_id or r.status not in {"OK", "UNASSIGNABLE", "ERROR", "CANCELLED"}:
            raise ValueError("invalid run record")
        if r.status == "UNASSIGNABLE" and r.evaluations:
            raise ValueError("unassignable run cannot have evaluations")
    if a.status == b.status == "UNASSIGNABLE":
        return "UNASSIGNABLE"
    if a.status != "OK" or b.status != "OK":
        return "INCOMPLETE"
    if a.algorithm_id != b.algorithm_id or a.seed != b.seed:
        return "CONFIG_MISMATCH"
    if not a.evaluations == a.budget == b.budget == b.evaluations:
        return "BUDGET_MISMATCH"
    return "MATCH"
