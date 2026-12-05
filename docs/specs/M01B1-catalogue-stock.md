# Spec 01B-1: catalogue + stock ledger (service layer)
IDs (author's mapping; verify against baseline.json): R04-01, R04-05, R04-06, R04-09, R04-11, R04-12; R05-01, R05-02, R05-03, R05-04, R05-08, R05-09, R05-11, R05-12.
Actors: catalogue manager (catalogue.manage), stock manager (stock.adjust/stock.reserve), cashier (catalogue.read/stock.read).
Rules from PDF: unique SKU per tenant; barcode ambiguity resolved; decimal quantities; no deletion of referenced products; immutable movement ledger; atomic reservation; negative stock prevention.
Design: movements append-only (trigger + no UPDATE/DELETE grant); balances are a projection updated by trigger in the same transaction; CHECK on_hand>=0, reserved>=0, reserved<=on_hand; reservation = row + guarded UPDATE (WHERE available>=qty) so concurrent buyers serialize on the row lock.
Tests: tests/retail/catalogue_stock.test.ts (16). Includes concurrent last unit and concurrent adjustments.
Not in slice: transfers, goods receipt, batch/lot/serial/expiry, costing/valuation, price lists, import, HTTP routes, UI. Services/digital never hold stock.
