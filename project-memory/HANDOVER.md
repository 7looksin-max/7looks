# Handover
01A gate: APPROVED by owner (open items R-15, R-16, no independent review).
01B-1 first run (owner, 2026-12-05 16:24): 53/55 passed, 2 failed. Cause: INSERT..ON CONFLICT checks CHECK(on_hand>=0) on the proposed row, so all stock decreases failed. Fix = migration 0006 (UPDATE first, INSERT if missing). A false evidence line ("55/55 passed") was committed in 6af6a24; corrected in the next commit. Lesson: record evidence only after reading real output.
Next: owner runs again; expect 56 tests (39 + 17). Then HTTP routes for catalogue/stock, goods receipt/transfers, purchases, POS sale, payments, tax/invoices, registers.
