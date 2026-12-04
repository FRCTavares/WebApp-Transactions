# Import redesign proposal

[Product reference](README.md) · [Current import flow](flows.md#5-import-a-file-inspect-results-and-handle-fx) · [Dependencies](dependencies.md)

The current page puts upload, preview summaries, several row tables, commit confirmation, history and batch details in one long view. The proposal gives each step one primary job. For bank files, you can make imported expenses as readable and actionable as manually entered ones. For Trading 212, the review focuses on trades, funding and FX.

## Screen plan

| Screen | Bank statement | Trading 212 |
| --- | --- | --- |
| **Import home** | Select Revolut or ActivoBank and upload the appropriate file. A separate **History** tab opens prior batches. | Select Trading 212 and upload the CSV from the same entry point. |
| **Review** | Show one list with **All new** and **Needs review** filters, plus a separate count and view for skipped rows. Each eligible row shows date, display name, amount, category and split indicator. Open it to rename, categorise and enter owed shares. Uncategorised rows can still be imported. | Show trades, other investment events and funding rows in their own sections. Surface blocking FX issues first. Call out unmatched deposits that can be imported and reconciled later. |
| **Confirm** | Show exactly how many transactions, renamed rows and owed shares are about to be saved. Summarise skipped rows and show **Import X transactions**. | Show investment events and any applicable transactions separately, with skipped and unmatched counts. |
| **Result and history** | Show what was saved and link to **Review in Activity** scoped to the batch. History shows batch details and a separate **Roll back import** action with impact preview. | Show what was saved and link to **Investments** and batch details. Use the same history and rollback entry. |

On desktop, review uses a compact table and an editor beside it. On mobile, use a short row list, a full-width editor and a single continue action. Returning from a row editor restores review filters and scroll position. Selecting another file replaces the draft only after confirming if there are edits.

## Bank statement example

A sample batch contains 15 rows. Twelve are new, two are duplicates and one is invalid. The review lists the twelve eligible rows by default. **Skipped (3)** explains why the others are excluded.

1. Open a row labelled **POS 0917 REST LDA** for **€60.00**.
2. Enter **Dinner at Ramiro**, choose the dining category and add **Ana owes €30.00** under the same split control used for manual entry. The editor shows **Your share €30.00**. Source text stays available in row details.
3. Save the draft row. It shows the new name and split back in the review list. Confirmation states **12 transactions · 1 renamed · 1 owed share**.
4. Commit the reviewed batch. The changed name is visible in Activity and the owed share appears in Owed To Me. The expense still records a €60.00 outflow, with €30.00 personal spending.

## Keep the existing rules

- Store the display description separately from source text and retain the original duplicate identity. Per-row edits belong to the current import. Reusable description rules are a separate existing API capability.
- Reuse the same category validation and owed split validation as Transactions. Enter each person and amount explicitly. The saved split should be one existing kind of owed item so existing repayment, Dashboard and Wealth calculations pick it up.
- Bind any reviewed edits to the exact file, source and preview. Validate again at commit and save transactions and linked owed items together. Keep the draft edits visible if the commit fails, and require review again when the underlying preview is stale. Never create owed items for skipped rows.
- Keep the existing Trading 212 distinction between a trade, a funding event and a linked bank transaction. Unresolved conversions which block commit need a clear explanation and next step. An allowed unmatched deposit should read as saved and awaiting reconciliation.
- Review rollback with imported splits and repayments added later. Reuse the batch dependency review work instead of introducing a second rollback path.

## Build and verification order

1. Prototype source selection, bank review and row editing, Trading 212 review, confirmation, and history on desktop and mobile. Use sample files and include a clean file, duplicate-only file, invalid row, stale preview, blocked FX and unresolved-deposit state.
2. Redesign the page around existing preview and batch operations first. Use the [preview issue #198](https://github.com/FRCTavares/WebApp-Transactions/issues/198), [batch Activity issue #200](https://github.com/FRCTavares/WebApp-Transactions/issues/200), [rollback issue #201](https://github.com/FRCTavares/WebApp-Transactions/issues/201) and [draft PR #210](https://github.com/FRCTavares/WebApp-Transactions/pull/210) to track overlap.
3. Add inline bank edits to the preview and commit contract. Keep post-import bulk categorisation available in Activity ([#199](https://github.com/FRCTavares/WebApp-Transactions/issues/199)). Verify on desktop and mobile that the renamed row appears in Activity and the split propagates to Owed To Me, Dashboard and Wealth. Verify re-import, cancellation and rollback with the same sample.
