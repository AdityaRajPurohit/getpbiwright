# Patterns

One rule per file, each with a bad and a good example. All names and data here are invented.
`pbi audit` enforces the ones marked **audit**; the rest are guidance the agent follows from `rules/getpbiwright.md`.

| Pattern | Audit rule |
|---|---|
| [dim-for-fact-column.md](dim-for-fact-column.md) | `dim-duplicates-fact-column` (warning) |
| [auto-date-time-off.md](auto-date-time-off.md) | `auto-date-table` (error) |
| [guard-divide.md](guard-divide.md) | `divide-unguarded` (error) |
| [bidirectional-needs-reason.md](bidirectional-needs-reason.md) | `relationship-no-reason` (error) |
| [userelationship-for-second-date.md](userelationship-for-second-date.md) | guidance |
| [reuse-existing-measure.md](reuse-existing-measure.md) | `duplicate-kb-measure` (warning) |

To add one: copy a file, keep it under 40 lines, use fake names. Never paste client tables, columns or numbers.
