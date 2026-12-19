# A dim table for a column the fact already has

**Rule:** do not add a dimension table whose columns all exist on the one fact it filters. A dimension earns its place when 2 or more facts share it (a conformed dimension).

**Why:** an extra table adds a relationship, a refresh, and a second place to keep in sync, and it buys nothing a column on the fact does not.

Bad: `Product` (ProductKey, ProductName, Category) related only to `Sales`, which already has all three columns.

Good: use `Sales[Category]` directly. Keep `Customer` as a dim because both `Sales` and `Returns` relate to it.

Audit: `dim-duplicates-fact-column` (warning).
