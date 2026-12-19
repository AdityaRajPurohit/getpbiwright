# Auto date/time off

**Rule:** turn off Power BI's auto date/time and use one shared date table.

**Why:** auto date/time adds a hidden `LocalDateTable_<guid>` for every date column. They bloat the model and cannot be shared or edited.

Bad: model contains `LocalDateTable_8d1f2a`, `LocalDateTable_c93b11`, one per date column.

Good: one `Calendar` table marked as the date table, related to each fact's date column. For a second date on the same fact, see [userelationship-for-second-date.md](userelationship-for-second-date.md).

Audit: `auto-date-table` (error).
