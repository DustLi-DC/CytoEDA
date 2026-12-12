import pytest
from backend.core.synthesizer import synthesize, truth_table, verify_generated


def test_python_all_tables():
    for n in (2, 3):
        for i in range(2**(2**n)):
            target = format(i, f"0{2**n}b")
            graph = synthesize(target, n)
            assert verify_generated(graph)["actual"] == target
            assert len(graph["nodes"]) <= 30


def test_python_parser():
    assert truth_table("A ^ B & !C", 3) == "00101101"
    assert truth_table("!(A | B)", 2) == "1000"
    assert truth_table("a ⊕ b", 2) == "0110"
    for expr in ("()", "A(", "A B", "!(", "C", "x()", "A ^", "", "A&&B", "1+1)", "(!A"):
        with pytest.raises(ValueError):
            truth_table(expr, 2)
    with pytest.raises(ValueError):
        synthesize("0012", 2)
    with pytest.raises(ValueError):
        synthesize("1111", 4)

