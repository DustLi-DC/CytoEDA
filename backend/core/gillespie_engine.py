"""Direct SSA for the linear counter benchmark. Times are right-continuous."""
from dataclasses import asdict, dataclass
from math import isfinite
import platform

import numpy as np
import scipy

from .linear_process import LinearProcess
from .numeric_inputs import count, nonnegative


@dataclass(frozen=True)
class Path:
    status: str
    spawn_key: tuple[int, ...]
    steps: int
    times: tuple[float, ...]
    states: tuple[tuple[int, int], ...]


def _draw(process, horizon, child, max_steps):
    rng = np.random.Generator(np.random.PCG64(child))
    x, y = process.initial
    times, states = [0.0], [(x, y)]
    steps = 0

    def stopped(code):
        # No partial trajectory can accidentally enter a time average.
        return Path(code, child.spawn_key, steps, (), ())

    while times[-1] < horizon:
        dx, dy = x * process.departure, y * process.departure
        xy, yx = x * process.exchange, y * process.exchange
        total = process.arrival + dx + dy + xy + yx
        if not isfinite(total):
            return stopped("NUMERIC_ERROR")
        if total == 0:
            break
        when = times[-1] + float(rng.exponential(1.0 / total))
        if when > horizon:
            break
        if when <= times[-1]:
            return stopped("NUMERIC_ERROR")
        if steps >= max_steps:
            return stopped("SIM_STEP_LIMIT_EXCEEDED")
        mark = rng.random() * total
        if mark < process.arrival:
            x += 1
        elif mark < process.arrival + dx:
            x -= 1
        elif mark < process.arrival + dx + dy:
            y -= 1
        elif mark < process.arrival + dx + dy + xy:
            x, y = x - 1, y + 1
        else:
            x, y = x + 1, y - 1
        steps += 1
        times.append(when)
        states.append((x, y))
    if times[-1] < horizon:
        times.append(horizon)
        states.append((x, y))
    return Path("OK", child.spawn_key, steps, tuple(times), tuple(states))


def sample_linear(process: LinearProcess, horizon, *, repeats, master_seed, max_steps):
    """One SeedSequence child per replication, independent of event counts."""
    end = nonnegative(horizon, "horizon")
    if not end:
        raise ValueError("horizon")
    count(max_steps, "max_steps", 1)
    count(repeats, "repeats", 1)
    children = np.random.SeedSequence(count(master_seed, "master_seed")).spawn(repeats)
    paths = [_draw(process, end, seed, max_steps) for seed in children]
    meta = {
        "model": "linear_counters", "parameters": asdict(process), "horizon": end,
        "master_seed": master_seed, "max_steps": max_steps, "repeats": repeats,
        "generator": "PCG64", "spawn_keys": [p.spawn_key for p in paths],
        "python": platform.python_version(), "numpy": np.__version__, "scipy": scipy.__version__,
    }
    return paths, meta
