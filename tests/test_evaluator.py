import pytest
from backend.core.evaluator import assess, compare, response_delay, summarize, wilson, worst_ratio


def check(t, y, expected=1, mode="step", tol=0.05):
    return assess(t, y, expected=expected, low=1, high=3, eps_ss=tol, eps=1e-9,
                  interpolation=mode)


def constant(y, expected=1):
    return check([0, 10], [y, y], expected)


def test_drift_precedes_threshold_and_uses_time():
    result = check([0, 8, 9, 10], [0, 4, 8, 8])
    assert result.status == "NON_STEADY" and result.drift == 0.5
    assert result.mean == 6 and result.outside_fraction == 0
    assert result.t50 is None and result.t50_reason == "non_steady"
    assert worst_ratio([constant(1, 0), result])["reason"] == "incomplete"


@pytest.mark.parametrize("expected,value,status,reason", [
    (0, 1, "PASS", None), (1, 3, "PASS", None), (1, 2, "FAIL", "gray_zone"),
    (0, 2, "FAIL", "gray_zone"), (0, 3, "FAIL", "wrong_side"), (1, 1, "FAIL", "wrong_side"),
])
def test_levels(expected, value, status, reason):
    r = constant(value, expected)
    assert (r.status, r.reason) == (status, reason)
    assert r.t50 is None and r.t50_reason == "no_transition"


def test_irregular_step_duration_excludes_terminal_jump():
    r = check([0, 7, 8.75, 9, 9.75, 10], [0, 4, 0, 4, 0, 1000])
    assert r.status == "PASS" and r.t50 == 7
    assert r.mean == 3 and r.outside_fraction == 0.25


def test_truncated_series_never_reaches_reference_midpoint():
    assert response_delay([0, 1, 2], [4, 3.8, 3.2], reference=0, eps=1e-9,
                          interpolation="linear") == (None, "not_reached")


def test_exact_drift_tolerance_is_inclusive():
    r = check([0, 9, 10], [4, 3, 3], tol=0.25)
    assert r.status == "PASS" and r.drift == 0.25


def test_linear_crossings_including_mid_segment_window_start():
    r = check([0, 7, 9, 10], [0, 0, 4, 2], mode="linear")
    assert r.status == "PASS" and r.mean == 3
    assert r.t50 == pytest.approx(7.75) and r.outside_fraction == 0.5
    falling = check([0, 6, 10], [4, 0, 0], 0, "linear")
    assert falling.t50 == 3 and falling.outside_fraction == 0


def test_first_crossing_and_ratio():
    r = check([0, 1, 3, 6, 10], [0, 4, 0, 3, 3])
    assert r.t50 == 1
    assert worst_ratio([constant(0.25, 0), r, constant(0.5, 0), constant(6)])["ratio"] == 6
    assert worst_ratio([r, constant(0, 0)])["reason"] == "zero_denominator"
    assert worst_ratio([r])["reason"] == "missing_class"


def test_status_accounting_and_zero_denominators():
    r = summarize(8, ["PASS", "FAIL", "FAIL", "NON_STEADY", "ERROR", "CANCELLED"])
    assert (r["valid"], r["started"], r["not_started"]) == (3, 6, 2)
    assert r["failure_rate"] == 2/3 and r["coverage"] == 3/8
    assert summarize(2, ["NON_STEADY"])["failure_rate"] is None
    assert summarize(0, [])["wilson95"] is None
    assert wilson(0, 200) == pytest.approx((0, 0.01884532637726658))
    assert wilson(200, 200)[1] == 1
    for items in (["UNASSIGNABLE"], ["ERROR", "PASS"]):
        with pytest.raises(ValueError):
            summarize(1, items)


def test_fisher_and_newcombe_references():
    r = compare(1, 10, 11, 14, independent=True)
    assert r["difference"] == pytest.approx(0.1-11/14)
    assert r["fisher_p"] == pytest.approx(0.0027594561852200836)
    # Independent cross-check using statsmodels confint_proportions_2indep, newcomb.
    assert r["newcombe95"] == pytest.approx((-0.8467933756068067, -0.2845344662345413))
    assert compare(0, 0, 2, 5, independent=True)["fisher_p"] is None
    with pytest.raises(ValueError):
        compare(1, 10, 11, 14, independent=False)


@pytest.mark.parametrize("t,y", [([0, True], [1, 2]), ([0, 1], [False, 2]),
                                  ([0, 0], [1, 2]), ([1, 2], [1, 2]),
                                  ([0, 1], [1]), ([0, 1], [1, float("nan")])])
def test_reject_invalid_series(t, y):
    with pytest.raises(ValueError):
        check(t, y)
