# Guard division

**Rule:** use `DIVIDE(numerator, denominator)` instead of the `/` operator in measures.

**Why:** `/` raises an error on a zero denominator, and a blank or single-member filter context makes that common. `DIVIDE` returns blank (or your alternate result) instead.

Bad:

```dax
Avg Price = [Total Sales] / COUNTROWS(Sales)
```

Good:

```dax
Avg Price = DIVIDE([Total Sales], COUNTROWS(Sales))
```

If a `/` is deliberate (denominator proven non-zero), add a `/// reason: ...` line above the measure and the audit accepts it.

Audit: `divide-unguarded` (error).
