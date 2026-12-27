---
title: Language guide
description: Learn Balans syntax for resources, faucets, sinks, rules, seeded randomness, and game economy assertions.
---
An economy is a plain-text `.econ` file. Declarations name values and actions. Rules use spaces for indentation; comments start with `#`. Keywords are case-sensitive.

## Resources and parameters

A resource is mutable and can have lower or upper bounds. A parameter is a fixed tuning value.

```text
resource gold = 100 min 0
resource shop_level = 1 min 1 max 10
param base_income = 35
```

Resource bounds clamp after each mutation. Parameters cannot be assigned to by a rule. All declaration names must be unique.

## Faucets and sinks

Faucets add a value to a resource; sinks subtract a value. The amount can use resource values, parameters and functions. Each flow has its own schedule, plus an optional condition.

```text
faucet daily_sales: +(base_income + shop_level * 15) gold every 1 day
sink daily_rent: -25 gold every 1 day when shop_level > 1
```

## Conditional rules

Rules run in declaration order, at most once per simulation step. Actions update resources sequentially.

```text
rule upgrade_shop when gold >= shop_level * 150 and shop_level < 10:
    gold -= shop_level * 150
    shop_level += 1
```

Supported assignment operators are `=`, `+=`, `-=`, `*=`, and `/=`. Numeric comparisons return booleans; use `and`, `or`, and `not` for conditions.

## Built-in functions

| Function | Result |
| --- | --- |
| `rand(a, b)` | Seeded floating-point value in the range from a to b |
| `chance(p)` | Seeded boolean, true with probability p in [0, 1] |
| `min(a, b)`, `max(a, b)` | Smaller or larger number |
| `floor(x)`, `ceil(x)` | Integer rounding down or up |

Version 0.1 supports these six functions only. Invalid domains and division by zero are diagnosed.

## Simulate and assert

```text
simulate 60 days runs 500 seed 42
assert gold.bankrupt_rate <= 0.05
assert shop_level.avg >= 3
```

There may be one simulation statement. Metrics are `min`, `max`, `avg`, `p50`, `p95`, and `bankrupt_rate`. The [simulation guide](/docs/simulation/) defines them precisely.

## Time units

Use either `tick/ticks` or calendar units (`hour/hours`, `day/days`, `week/weeks`). Calendar units normalize to hours. Do not mix the families in one program.

The [formal specification](/docs/spec/) lists grammar, diagnostics, typing, and complete runtime rules.
