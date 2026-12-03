# End-to-end flows

[Product reference](README.md) · [Screens](screens.md) · [Data dependencies](dependencies.md)

## 1. Sign in, get access and set preferences

Google sign-in gives Vault an identity. The API issues its own session and checks access. Pending and denied users see dedicated states. Approved users can enter the app and complete onboarding when their preferences require it. Settings can change saved presentation and goal preferences. Theme is local to the browser. Sign-out clears local session state and the offline API cache. The public Privacy page is reachable before sign-in.

[App shell](../../frontend/src/App.tsx) · [Auth architecture](../auth-options.md) · [Preferences service](../../backend/app/services/user_preferences_service.py)

## 2. Add and manage everyday transactions

1. Open **Transactions / Activity**, select **Money Out** or **Money In**, and tap **Add**.
2. Enter a description and positive amount, set the date, and choose the cashflow type and applicable category. The manual form creates EUR transactions. Keep the user's description separate from any source text on imported rows.
3. Save a normal transaction or use the owed or repayment section before saving. Transactions refreshes its list and category options. Dashboard uses the saved data for its selected period.
4. To find a row later, use direction, month, search and category/source/cashflow filters as applicable. Edit the existing row to change a description or category. Desktop CSV export uses the selected direction, dates, search, category, source and cashflow type.
5. For deletion, check relationships first. An ordinary unlinked row can be deleted. Linked owed expenses open a preview with the available actions, which can include deleting eligible owed items or preserving them under an existing person. Existing payments and allocations can block actions. A stale relationship preview is rejected if the links change.

[Transactions page](../../frontend/src/pages/TransactionsPage.tsx) · [Editor](../../frontend/src/components/TransactionForm.tsx) · [Delete dialog](../../frontend/src/components/transactions/TransactionDeleteDialog.tsx) · [Financial commands](../../backend/app/services/financial_command_service.py)

## 3. Split an expense and track the balance

| Starting point | User action | What Vault records |
| --- | --- | --- |
| New Money Out | Enable **Someone owes me for this**. Pick or type a name and enter an amount for each person. | One expense and linked owed items. A combined command saves them together. |
| Existing Money Out | Choose **Owed** or **Add owed** and enter one or more shares up to the expense's remaining assignable amount. | Linked owed items. The dialog also permits an existing incoming payment, with optional allocation of leftover money to that person's other items. |
| Standalone obligation | Use **Owed To Me → Add** and fill in the person, reason and amounts. The form supports a transaction reference and already-paid amount. | An owed item, optionally linked to an expense. Without a link it affects the owed balance rather than reducing a transaction's personal spending. |

For a €60 dinner with €30 owed by Ana, the expense retains €60 and personal spending is €30. A €20 repayment applied to dinner leaves Ana owing €10. The original share and the remaining balance serve different purposes.

[Create split UI](../../frontend/src/components/transactions/TransactionCreateOwedSection.tsx) · [Existing split UI](../../frontend/src/components/transactions/TransactionOwedSplitDialog.tsx) · [Owed page](../../frontend/src/pages/OwedPage.tsx) · [Owed service](../../backend/app/services/owed_service.py)

## 4. Settle or correct a repayment

| Situation | Current entry point and behavior |
| --- | --- |
| Money came in and has yet to be entered | In **Money In → Add**, enable **Pays owed expenses**, select the payer, and allocate amounts to their open items. Save the incoming transaction and linked payment together. |
| Money is already in Activity, or a repayment only needs an owed record | Desktop **Owed To Me → Record Payment** lets you enter payer, amount, date and method. You may link an existing incoming transaction. The automatic plan applies to the person's oldest open items by creation order and can stop before a chosen item. Custom amounts override that plan. |
| Payment exceeds what you allocate | The payment keeps an unallocated remainder. The forms allow a leftover category where applicable. Review this separately from the portion reimbursing expenses. |
| Just close an owed item | **Mark paid** sets its paid amount to the total. It does not create a Money In or an allocated payment record. |
| Reverse an incorrectly recorded payment | The payment deletion API reverses its allocations. An existing linked incoming transaction is a separate record. The standard Owed screen does not expose a payment deletion control. |

Check the person's balance after a partial or full repayment. If an incoming transaction already exists, linking it avoids entering the same receipt a second time. Mobile users currently have the Money In entry flow, while the separate modal entry on Owed is desktop-only.

[Money In repayment controls](../../frontend/src/components/transactions/TransactionCreateRepaymentSection.tsx) · [Record Payment](../../frontend/src/components/owed/RecordPaymentModal.tsx) · [Allocations and reversal](../../backend/app/services/owed_service.py)

## 5. Import a file, inspect results and handle FX

1. In **Import**, pick a source and upload a supported file. The file picker guides users to Revolut and Trading 212 CSV or ActivoBank XLSX. The ActivoBank parser also handles CSV. Bank imports start with the source description. Trading 212 classifies supported rows into investment events and, where applicable, transactions.
2. Preview new rows, duplicates, invalid rows and EUR conversion issues. Trading 212 deposits can remain explicitly unresolved while awaiting an exact eligible bank-side match. Other blocking FX issues must be resolved before committing.
3. Confirm the preview and commit the same file. The API revalidates the preview, skips duplicate and invalid rows, and stores the batch and eligible rows together.
4. Open the batch in **Import history** to inspect processed transactions and events. Use **Transactions** to rename imported expenses, edit categories or add owed shares after import.
5. **Delete batch** is a separate deletion route from deleting an individual expense. See the [rollback dependency note](dependencies.md#operations-that-affect-related-records) and [draft PR #210](https://github.com/FRCTavares/WebApp-Transactions/pull/210) before redesigning it.

A typical route for Francisco is to manually enter everyday activity and import Trading 212 history when updating his investments. Importing bank files and reconciling a broker transfer are separate decisions.

[Import UI](../../frontend/src/pages/ImportPage.tsx) · [Import service](../../backend/app/services/import_service.py) · [Trading 212 parser](../../backend/app/importers/trading212.py) · [FX resolution](../../backend/app/services/import_fx_resolution_service.py)

## 6. Update investments and wealth

1. Import broker events, or add a manual buy/sell from **Investments** for assets held elsewhere. The same investment event model feeds positions, realised gains and portfolio history. Trades affect the investment goal for their month.
2. Use **Refresh prices** for current data, **Backfill** for historical price coverage and **Resolve FX** for unresolved historical conversions on stored records. Holdings and derived wealth can then use updated valuations.
3. In **Wealth**, create manual accounts and enter dated balances. Use new snapshots to record balance changes over time. Use account edit/archive, snapshot edit or deletion to correct the appropriate record.
4. The Wealth chart combines manual balances, derived investments and owed balances. Recording a repayment changes outstanding owed money. Update a manual bank snapshot separately when you want Wealth to reflect a new bank balance.

[Investments page](../../frontend/src/pages/InvestmentsPage.tsx) · [Wealth page](../../frontend/src/pages/WealthPage.tsx) · [Valuation](../../backend/app/services/investment_valuation_service.py) · [Wealth aggregation](../../backend/app/services/wealth_service.py)

## 7. Review the month, organise data and export

- **Dashboard** uses the selected month for income, personal spending, reimbursements, net investment activity and goals. Open a spending category to inspect underlying expenses. Adjust trip savings for that month from the cashflow panel. Change the default goals in **Settings**.
- **Categories** manages categories used by Transactions and reporting. Before deleting one in use, preview affected transactions and replace the category or resolve the affected rows individually. Archive when you want to stop offering it for future entry while keeping existing references.
- **Export / Backup** downloads personal JSON. Transactions and Owed provide scoped CSV exports on desktop. Restoration is separate tooling. **Settings → Danger zone** handles confirmed account deletion through the account API.

[Dashboard](../../frontend/src/pages/DashboardPage.tsx) · [Categories](../../frontend/src/components/categories/TransactionCategoriesPanel.tsx) · [Export](../../frontend/src/pages/ExportPage.tsx) · [Settings](../../frontend/src/pages/SettingsPage.tsx)
