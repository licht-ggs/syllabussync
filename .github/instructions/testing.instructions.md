---
applyTo: "apps/**/*.test.{ts,tsx}"
---

# Test guidance

- Use the existing package scripts, Vitest configuration, fixtures, and
  helpers. Do not install tools or add dependencies solely for convenience.
- Prefer a few focused tests that fail before the change and verify behavior
  and edge cases. Preserve accepted coverage; avoid duplicate assertions and
  tests for behavior the application does not implement.
- Use fixed clocks and explicit IANA timezones for date/deadline tests where
  possible. Keep tests independent of the developer's local timezone.
- For concurrency and authorization tests, assert the actual API/database
  contract and verify stored data is not overwritten on conflict.
- Use synthetic or permissioned documents for document/OCR/AI tests. Mocked
  provider tests do not establish live provider quality or availability.
- Run focused tests first, then relevant package/root checks. Report exact
  commands and distinguish pass, fail, blocked, and not-run results.
- Database tests belong to the existing pgTAP suite and must run only against
  an explicitly authorized isolated local database.
