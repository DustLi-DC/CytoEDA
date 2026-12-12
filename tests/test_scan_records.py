from dataclasses import replace
import pytest

from backend.core.scanner import BudgetRecord, audit_budget, audit_grid, grid_points


def test_order_and_excluded_statuses():
    assert grid_points([0, 1], [3, 4]) == ((0, 3), (1, 3), (0, 4), (1, 4))
    result = audit_grid([0, 1], [3, 4], [
        (0, 3, "PASS"), (0, 4, "UNASSIGNABLE"), (1, 4, "NON_STEADY")])
    assert result["counts"] == dict(PASS=1, UNASSIGNABLE=1, NON_STEADY=1, MISSING=1)
    assert result["valid"] == 1 and result["planned"] == 4
    assert audit_grid([0], [0], [])["pass_fraction_valid"] is None


def test_bounds_and_duplicate_rejection():
    assert len(grid_points(range(15), range(15))) == 225
    for axis in [[], [1, 1], [2, 1], range(16), [float("inf")]]:
        with pytest.raises(ValueError):
            grid_points(axis, [0])
    for records in [[(0, 0, "FAIL")] * 2, [(1, 0, "FAIL")], [(0, 0, "UNKNOWN")]]:
        with pytest.raises(ValueError):
            audit_grid([0], [0], records)


def test_declared_vs_actual_budget():
    a = BudgetRecord("version1", 3, 40, 40, "OK")
    assert audit_budget(a, a) == "MATCH"
    assert audit_budget(a, replace(a, seed=8)) == "CONFIG_MISMATCH"
    assert audit_budget(a, replace(a, algorithm_id="version2")) == "CONFIG_MISMATCH"
    assert audit_budget(a, replace(a, evaluations=39)) == "BUDGET_MISMATCH"
    assert audit_budget(a, replace(a, budget=41)) == "BUDGET_MISMATCH"
    unavailable = replace(a, status="UNASSIGNABLE", evaluations=0)
    assert audit_budget(unavailable, unavailable) == "UNASSIGNABLE"
    assert audit_budget(a, unavailable) == "INCOMPLETE"
    with pytest.raises(ValueError):
        audit_budget(a, replace(a, status="UNASSIGNABLE"))
