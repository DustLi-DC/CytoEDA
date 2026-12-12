"""Small digital logic CLI. No server or external package is required."""
import argparse
import itertools
import json
from functools import lru_cache
from pathlib import Path


def check_arity(n):
    if type(n) is not int or n not in (2, 3):
        raise ValueError("INPUTS")


def assignments(n):
    check_arity(n)
    return itertools.product((0, 1), repeat=n)


def truth_table(expression, n):
    """Convert infix to postfix and evaluate separately on each assignment."""
    check_arity(n)
    if not isinstance(expression, str) or len(expression) > 256:
        raise ValueError("EXPR")
    aliases = str.maketrans("∧∨⊕¬~+*", "&|^!!|&")
    prec = {"|": 1, "^": 2, "&": 3, "!": 4}
    tokens, ops = [], []
    operand = True
    for token in expression.upper().translate(aliases):
        if token.isspace():
            continue
        if operand:
            if token in "(!":
                ops.append(token)
                continue
            if token not in "ABC"[:n] + "01":
                raise ValueError("EXPR")
            tokens.append(token)
            operand = False
        elif token == ")":
            while ops and ops[-1] != "(":
                tokens.append(ops.pop())
            if not ops:
                raise ValueError("EXPR")
            ops.pop()
        elif token in "&|^":
            while ops and prec.get(ops[-1], 0) >= prec[token]:
                tokens.append(ops.pop())
            ops.append(token)
            operand = True
        else:
            raise ValueError("EXPR")
    if operand or "(" in ops:
        raise ValueError("EXPR")
    tokens.extend(reversed(ops))
    truth = []
    for bits in assignments(n):
        values = dict(zip("ABC", bits)) | {"0": 0, "1": 1}
        stack = []
        for token in tokens:
            if token in values:
                stack.append(values[token])
            elif token == "!":
                stack.append(1-stack.pop())
            else:
                b, a = stack.pop(), stack.pop()
                stack.append({"&": a & b, "|": a | b, "^": a ^ b}[token])
        truth.append(str(stack[0]))
    return "".join(truth)


@lru_cache(maxsize=2)
def _library(n):
    """Enumerate by increasing expression cost, independently of the JS relaxation."""
    codes = {}
    for key, column in zip("ABC", zip(*assignments(n))):
        codes[tuple(column)] = (0, 0, key)
    cost = 0
    while len(codes) < 2 ** (2 ** n):
        cost += 1
        candidates = {}

        def record(bits, depth, args):
            if bits not in codes and (bits not in candidates or depth < candidates[bits][1]):
                candidates[bits] = (cost, depth, args)

        for a, (ca, da, _) in codes.items():
            if ca == cost-1:
                record(tuple(1-i for i in a), da+1, (a,))
            for b, (cb, db, _) in codes.items():
                if a < b and ca+cb+1 == cost:
                    record(tuple(int(not (i or j)) for i, j in zip(a, b)), max(da, db)+1, (a, b))
        codes.update(candidates)
    return codes


def synthesize(target, n):
    check_arity(n)
    if not isinstance(target, str) or len(target) != 2**n or set(target) - {"0", "1"}:
        raise ValueError("TARGET")
    library = _library(n)
    nodes, levels, used = [], {}, {}

    def emit(key, kind, pins):
        levels[key] = 1+max((levels[p] for p in pins), default=-1)
        nodes.append(dict(id=key, type=kind, pins=pins))
        return key

    for key in "ABC"[:n]:
        emit(key, "IN", [])

    def build(bits):
        if bits in used:
            return used[bits]
        _, _, args = library[bits]
        if isinstance(args, str):
            return args
        pins = [build(arg) for arg in args]
        key = emit(f"G{len(used)+1}", "NOT" if len(pins)==1 else "NOR", pins)
        used[bits] = key
        return key

    emit("Y", "OUT", [build(tuple(map(int, target)))])
    if len(nodes) > 30:
        raise ValueError("LIMIT")
    for node in nodes:
        rank = levels[node["id"]]
        layer = [key for key, level in levels.items() if level == rank]
        node.update(x=rank*185, y=(layer.index(node["id"])-(len(layer)-1)/2)*135)
    return {"schema": "cytoeda.logic/1", "n": n, "nodes": nodes, "target": target}


def verify_generated(graph):
    """Evaluate generated topologically sorted nodes, independent of expression costs."""
    n = graph["n"]
    depths, truth = {}, []
    for bits in assignments(n):
        values = dict(zip("ABC", bits))
        for node in graph["nodes"]:
            key, pins = node["id"], node["pins"]
            operands = [values[p] for p in pins]
            if node["type"] == "OUT":
                values[key] = operands[0]
            elif node["type"] != "IN":
                values[key] = int(not any(operands))
            depths[key] = max((depths[p] for p in pins), default=-1)+1
        truth.append(str(values["Y"]))
    actual = "".join(truth)
    return dict(actual=actual, equivalent=actual == graph["target"],
                gates=len(graph["nodes"])-n-1, depth=depths["Y"]-1)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    inputs = parser.add_mutually_exclusive_group(required=True)
    inputs.add_argument("--expr")
    inputs.add_argument("--truth")
    parser.add_argument("--inputs", type=int, choices=(2, 3), default=2)
    parser.add_argument("--output", type=Path)
    args = parser.parse_args()
    try:
        target = truth_table(args.expr, args.inputs) if args.expr is not None else args.truth
        graph = synthesize(target, args.inputs)
    except ValueError as exc:
        parser.error(str(exc))
    report = verify_generated(graph)
    if not report["equivalent"]:
        raise RuntimeError("VERIFICATION_FAILED")
    if args.output:
        args.output.write_text(json.dumps(graph, indent=2), encoding="utf-8")
    print(json.dumps(report))
