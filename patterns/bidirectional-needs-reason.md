# Bidirectional and many-to-many need a stated reason

**Rule:** a bidirectional or many-to-many relationship must carry a `/// reason: ...` comment directly above it.

**Why:** both can create ambiguous filter paths and slow queries. They are sometimes right (a shared slicer), so the audit asks you to say why, not to remove them.

Bad:

```
relationship returns-customer
	crossFilteringBehavior: bothDirections
```

Good:

```
/// reason: the Customer slicer must also filter Returns
relationship returns-customer
	crossFilteringBehavior: bothDirections
```

Audit: `relationship-no-reason` (error).
