"""Analytic test problem: two counters with independent arrivals and symmetric exchange.

An arrival increments the first counter. Each item leaves at rate d or
moves to the opposite counter at rate k. Setting k=0 gives the ordinary
immigration-death process. There are no circuit data or fitted parameters.
"""
from dataclasses import dataclass

from .numeric_inputs import count, nonnegative


@dataclass(frozen=True)
class LinearProcess:
    arrival: float
    departure: float
    exchange: float = 0.0
    initial: tuple[int, int] = (0, 0)

    def __post_init__(self):
        for name in ("arrival", "departure", "exchange"):
            object.__setattr__(self, name, nonnegative(getattr(self, name), name))
        if not isinstance(self.initial, tuple) or len(self.initial) != 2:
            raise ValueError("initial")
        for n in self.initial:
            count(n, "initial")

    def drift(self, x, y):
        flow = self.exchange * (x - y)
        return self.arrival - self.departure * x - flow, flow - self.departure * y
