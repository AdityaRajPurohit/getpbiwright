# One date table, USERELATIONSHIP for the second date

**Rule:** when a fact has two dates (order and ship), keep one active relationship to the shared date table and mark the other inactive. Pick it per measure with `USERELATIONSHIP`.

**Why:** a second date table duplicates the calendar and doubles slicers; two active relationships are not allowed.

Bad: `Calendar` and `Ship Calendar`, both full copies.

Good:

```dax
Sales by Ship Date =
CALCULATE([Total Sales], USERELATIONSHIP(Sales[ShipDate], Calendar[Date]))
```

Audit: guidance only.
