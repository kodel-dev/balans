---
title: How simulation works
description: Understand deterministic Monte Carlo game economy simulation, seeded PRNG, step granularity, bankruptcy rate and percentiles.
---
A single run follows one possible sequence of random events. Monte Carlo repeats the same economy across many independently seeded runs, then summarizes terminal values and risk.

## Repeatable runs

The core uses Mulberry32 with deterministic per-run seed derivation through a 32-bit SplitMix mixer. The same valid model, seed, and runtime semantics produce the same report. A different seed changes the random sample, not the underlying economy rules.

## Step resolution

A tick simulation uses steps of one tick. Calendar simulations normalize durations to hours and take the greatest common divisor of the simulation unit multiplier and all flow intervals.

For example, an experiment of two days containing a twelve-hour flow runs four steps. Rules run every step, not just once per calendar day.

Each step executes in this order:

1. Due faucets, in source order.
2. Due sinks, in source order.
3. Eligible rules, in declaration order.
4. Bankruptcy detection and optional timeline collection.

Each mutation clamps immediately to the resource bounds. Conditions short-circuit; an unexecuted right-hand side does not consume random numbers.

## Measure terminal outcomes

For N runs, the terminal values are the resource values at the last step.

| Metric | Definition |
| --- | --- |
| min and max | Smallest and largest terminal values |
| avg | Arithmetic mean of terminal values |
| p50 | Median, using R-7 linear interpolation |
| p95 | 95th percentile, using R-7 linear interpolation |
| bankrupt_rate | Fraction of runs where the resource reached zero or below at the end of any step |

For R-7 percentiles, sort the values, compute position p × (N − 1), then linearly interpolate between the adjacent observations. Bankruptcy is not just a terminal value: a recovery after zero still counts. Apply this metric only to resources where a zero balance is meaningful.

## Assertions and failed experiments

An assertion compares a metric with a numeric target. A failed assertion is evidence about the economic model, not an engine crash. Invalid programs do not run; numeric runtime errors abort rather than producing misleading reports.

The default work budget is 10,000,000 run-steps. For a calendar model, total steps are base duration divided by step size. Multiply steps by runs to estimate the budget required.

`--timeline` records up to 100 checkpoints for each resource, with mean, median and p95. The timeline is sampled; it does not replace the exact terminal summaries or bankruptcy check.

See [the formal runtime specification](/docs/spec/) for precise PRNG, work-budget and reporting rules.
