# Reuse an existing measure

**Rule:** before writing a measure, search the model and the KB (`pbi kb find <term>`). If the same expression already exists under another name, call it instead of copying it.

**Why:** two copies drift apart, and then two reports show different numbers for the same name.

Bad: `Revenue = SUM(Sales[Amount])` next to the KB's `Total Sales = SUM(Sales[Amount])`.

Good: `Net Revenue = [Total Sales] - [Total Returns]`.

Audit: `duplicate-kb-measure` (warning), when run inside a workspace whose KB has a `measure` fact with the expression in backticks.
