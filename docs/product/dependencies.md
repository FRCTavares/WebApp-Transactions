# Data dependencies and change checks

[Product reference](README.md) · [Screens](screens.md) · [Flows](flows.md)

## Which records own which values

| Record or service | Owns | Read by or linked to |
| --- | --- | --- |
| Transaction | Date, direction, amount/currency, editable description, source text, category, cashflow type, source/account and import provenance. | Transactions and CSV; Dashboard cashflow and category detail; linked expense shares, repayments and selected broker funding events. |
| Owed item | Person label, reason, total owed, amount paid, balance and status. May reference a Money Out transaction. | Owed To Me and transaction labels; linked shares affect Dashboard personal spending; active remaining balance contributes to current Wealth. |
| Owed payment and allocations | Who paid, when, method, payment amount, optional Money In link and allocations to one or more owed items. | Owed balances; Money In metadata; reimbursed and leftover amounts for Dashboard. Payment reversal adjusts linked allocations and balances. |
| Owed item event | Dated history of obligation changes. | Wealth reconstructs historical owed value by effective date. Current Wealth uses active owed balances directly. |
| Investment event | Trade, deposit, withdrawal or other broker activity with currency, FX, instrument and relevant funding links. | Holdings, gains, investment cashflow, portfolio trend and derived Wealth. A broker event can be linked to an owned transaction. |
| Market price and price history | Current and dated market prices and rates used by valuation. | Investment views and Wealth. Shared price cache is outside the personal export. |
| Wealth account and snapshot | Manual balance source, account attributes, dated balances and their EUR conversion. | Wealth current total, grouped accounts and historical chart. Derived balances are calculated from investments and owed items. |
| Transaction category | User-managed labels and active/inactive state. The transaction stores a category label. | Filters, forms, exports and Dashboard rollups. Renaming or deleting in-use labels crosses the category and transaction boundary. |
| Import preview and batch | Preview identity and binding to reviewed file/source/result; provenance and counters on committed rows. | Import history, duplicate detection, Activity batch scope and rollback. A batch can be linked from transactions, investment events, owed items or wealth snapshots. |
| Preferences and monthly trip savings | User presentation preferences, investment goal, default trip savings, and dated trip savings allocations. | Settings/onboarding, display formatters and Dashboard. Updating the trip default snapshots historical defaults and updates current/future defaults through the preferences service. |

See the [models](../../backend/app/models), [user ownership notes](../multi-user-data-model.md), and [API routes](../../backend/app/main.py).

## Reporting definitions to preserve

- **Direction and cashflow type answer different questions.** Money In / Money Out show transaction direction. Reporting uses cashflow type and eligible investment links to decide what belongs in ordinary income or expense. Preserve transfers, investment funding and reimbursements when changing filters or categories.
- **Personal spending uses the assigned share.** Monthly personal spending subtracts linked owed totals from eligible expenses in the expense's month. An outstanding balance uses the owed amount remaining. Reimbursements are allocated by the payment and belong to its own date. Extra payment money is tracked separately and can count as income.
- **Net investment activity is buys minus sells in EUR.** A transfer into the broker changes funding, while buying or selling changes the investment goal figure. A required non-EUR trade conversion still pending makes net invested and available net unavailable. When available, available net is personal net less net invested and the month's trip savings allocation.
- **Wealth combines balances at a point in time.** It uses the latest eligible manual snapshots, derived investment value and owed remaining. Historical points carry snapshots forward and reconstruct owed events. Derived account snapshots are excluded from the manual total so an investment or owed balance contributes once. Monthly cashflow and Wealth answer different questions.
- **Valuation and cost basis serve different outputs.** Moving weighted-average acquisition cost drives cost basis and realised gains. Market prices and FX determine valuation. Missing data can affect value coverage even when an event and holding exist.
- **Preserve currencies and dates across layers.** A display preference changes formatting. Money and FX calculations use the stored values and relevant transaction, payment, snapshot or valuation date. Month-specific metrics and all-time outstanding balances can appear on the same screen.

[Monthly summary](../../backend/app/services/summary_service.py) · [Reporting queries](../../backend/app/repositories/summary_repository.py) · [Investment cashflow](../../backend/app/services/investment_cashflow_service.py) · [Cost basis](../../backend/app/services/investment_cost_basis.py) · [Wealth](../../backend/app/services/wealth_service.py)

## Operations that affect related records

| Operation | Follow the established write path | Check downstream |
| --- | --- | --- |
| Add a shared expense or add shares later | Financial command creates linked obligations and validates the total against expense capacity. Multiple people share the same transaction. | Transaction listing, owed balances, personal spending and Wealth. |
| Receive or undo a payment | Use the owed payment and allocations service. Linked receipts have finite available capacity. Keep the distinction between mark-paid and receipt recording. | Partial/full status, unallocated money, linked receipt, monthly reimbursement and owed event history. |
| Delete an expense or incoming transaction | Use the existing relationship preview and command for linked expenses. Linked repayments can block ordinary deletion. Revalidate the relationship version when executing the reviewed action. | Paid-history protection, no orphaned links, preserved or deleted debts as selected, and totals refreshed afterward. |
| Rename an imported transaction | Use the transaction edit path. Description cleanup rules are an existing API for applying reusable name mappings. Keep the original text, source, batch and dedupe identity. | Search, CSV, historic imports, and stability of any text-matching rules. |
| Bulk update or remove a category | Category management already has usage preview, bulk replacement and individual reassignment. In batch-scoped Activity, bulk categorisation uses explicit selection. The server validates ownership and category compatibility for every row before it changes the selection. | Correct user and row scope, eligible cashflow types, transaction filters and category reporting. |
| Import or delete a batch | Import binds the preview to the user, source, file and resolved payload. Commit saves eligible rows and any imported shares together. Batch rollback previews counts and dependencies and checks them again before deleting. | Review allocations, paid obligations and links outside the batch. Rollback removes eligible records by batch provenance and refreshes history. |
| Resolve FX, reconcile funding or refresh prices | Use the import/resolution, matching and market data services already in use. Keep source amounts and the distinction between conversion and bank funding confirmation. | Investment availability, original currency, bank cashflow exclusion, positions and Wealth. |
| Change a snapshot, account or goal | Use Wealth for manual balances and Settings/Dashboard for preferences and dated allocations. | Latest versus dated totals, historical goals, derived wealth exclusion and relevant empty/unavailable states. |
| Export, restore or delete an account | Use existing export/recovery/account services and their ownership rules. | Referential integrity, user isolation, cache/session cleanup and upstream backup retention policy. |

[Financial commands](../../backend/app/services/financial_command_service.py) · [Import binding](../../backend/app/services/import_preview_binding_service.py) · [Categories](../../backend/app/services/transaction_category_service.py) · [Account deletion](../../backend/app/services/account_deletion_service.py)

## Before adding a feature

1. Name the user task and its current entry points. Search the screen inventory, API and open PRs for the same action. Decide whether work belongs in the existing flow, an additional entry point using the same operation, or a new operation with distinct behavior.
2. Name the written record, effective date and currency. List links that will be created or removed and the Dashboard, Wealth, chart, history and export views that consume the result. For mutations, check undo, duplicate submission, stale previews and partial failure where they apply.
3. Validate a normal case and the edge cases the change touches on desktop and mobile. Use sample data and check user-facing totals before and after the write. Update the inventory and flow documentation in the same change if behavior changes.

## Existing verification entry points

These tests document the intended behavior. They were reviewed as references for this document.

| Change area | Existing tests |
| --- | --- |
| Transaction splits, payments and deletion | [Financial commands](../../backend/tests/test_financial_commands.py), [deletion commands](../../backend/tests/test_transaction_deletion_commands.py), [payment reversal](../../backend/tests/test_owed_payments_delete.py), [owed UI](../../frontend/tests/OwedPage.test.tsx) |
| Dashboard totals and investment goals | [Cashflow types and reimbursement](../../backend/tests/test_summary_cashflow_type.py), [investment cashflow](../../backend/tests/test_summary_investment_cashflow.py), [categories](../../backend/tests/test_summary_categories.py), [trip savings](../../backend/tests/test_trip_savings.py), [Dashboard browser flow](../../frontend/e2e/dashboard.spec.ts) |
| Import, provenance and FX | [Trading 212 events](../../backend/tests/test_import_trading212_events.py), [preview binding](../../backend/tests/test_import_preview_binding.py), [batch history and rollback](../../backend/tests/test_import_batches.py), [batch scope and bulk categorisation](../../backend/tests/test_transaction_filters.py), [import FX](../../backend/tests/test_import_fx_resolution.py), [import browser flow](../../frontend/e2e/import.spec.ts) |
| Wealth and investment history | [Owed and investments in Wealth](../../backend/tests/test_wealth_summary_owed_total.py), [Wealth history](../../backend/tests/test_wealth_monthly_history.py), [investment valuation](../../backend/tests/test_investment_historical_valuation.py), [positions](../../backend/tests/test_investment_positions.py) |
| Categories | [Category model and replacement](../../backend/tests/test_transaction_categories.py), [category replacement browser flow](../../frontend/e2e/category-replacement.spec.ts) |
| Ownership, export and recovery | [Ownership boundaries](../../backend/tests/test_ownership_boundaries.py), [export](../../backend/tests/test_export.py), [restore dry run](../../backend/tests/test_json_export_restore_dry_run.py), [account deletion](../../backend/tests/test_account_deletion.py) |
| Cross-screen states | [Themes](../../frontend/e2e/theme-page-coverage.spec.ts), [interactive states](../../frontend/e2e/interactive-state-coverage.spec.ts), [offline](../../frontend/e2e/offline.spec.ts) |
