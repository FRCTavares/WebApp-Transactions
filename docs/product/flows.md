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
| Money is already in Activity, or a repayment only needs an owed record | On desktop, use **Owed To Me → Record Payment**. On a phone, choose **Record payment** on the person’s Owed card. Enter the amount, date and method. You may link an existing incoming transaction. The automatic plan applies to the person's oldest open items by creation order and can stop before a chosen item. Custom amounts override that plan. |
| Payment exceeds what you allocate | The payment keeps an unallocated remainder. The forms allow a leftover category where applicable. Review this separately from the portion reimbursing expenses. |
| Just close an owed item | **Mark paid** sets its paid amount to the total. It does not create a Money In or an allocated payment record. |
| Reverse an incorrectly recorded payment | The payment deletion API reverses its allocations. An existing linked incoming transaction is a separate record. The standard Owed screen does not expose a payment deletion control. |

Check the person's balance after a partial or full repayment. If an incoming transaction already exists, linking it avoids entering the same receipt a second time.

[Money In repayment controls](../../frontend/src/components/transactions/TransactionCreateRepaymentSection.tsx) · [Record Payment](../../frontend/src/components/owed/RecordPaymentModal.tsx) · [Allocations and reversal](../../backend/app/services/owed_service.py)

## 5. Import a file, inspect results and handle FX

1. In **Import**, pick Revolut (CSV or PDF), ActivoBank (XLSX or PDF), or Trading 212 (CSV). Trading 212 shows investment events alongside any applicable transactions.
2. Review **New**, **Already imported**, and **Needs attention**. Open the skipped row groups for reasons. Correct invalid rows in the source file to import them later. For transaction or investment rows with blocking FX issues, resolve the conversion and refresh the preview. Eligible unmatched Trading 212 deposits can wait for bank matching in Investments.
3. Edit eligible bank rows in the preview to rename or categorise them or add owed shares to eligible expenses. Uncategorised rows can still import. Confirm the reviewed rows and commit. If Vault requires a fresh preview, it keeps edits for unchanged eligible rows and flags edits it could not carry forward.
4. Open **Review in Activity** from the completion screen or **History**. Activity uses the batch ID in the URL, includes every statement date, and keeps scope when you switch between **Money In** and **Money Out**. Filter to uncategorised rows and select transactions to apply a compatible active category. History also lets you inspect the batch’s transaction and investment rows.
5. In **History**, choose **Rollback** to review the file, date, and affected record counts. Check dependency blockers before confirming. The backend checks the batch again before removal. Successful rollback removes the batch from history and its Activity link becomes unavailable.

[Import UI](../../frontend/src/pages/ImportPage.tsx) · [Import service](../../backend/app/services/import_service.py) · [Trading 212 parser](../../backend/app/importers/trading212.py) · [FX resolution](../../backend/app/services/import_fx_resolution_service.py) · [Browser checks](../../frontend/e2e/import.spec.ts)

## 6. Update investments and wealth

1. Import broker events, or add a manual buy/sell from **Investments** for assets held elsewhere. The same investment event model feeds positions, realised gains and portfolio history. Trades affect the investment goal for their month.
2. Use **Refresh prices** for current data, **Backfill** for historical price coverage and **Resolve FX** for unresolved historical conversions on stored records. These actions appear under **Data maintenance**. Valuation coverage identifies holdings with missing prices or FX and flags estimated historical data.
3. In **Wealth**, create manual accounts and enter dated balances. Use **Update balance** to add the selected month’s snapshot or edit an existing balance. Dashboard **Follow-ups** can open the account’s snapshot form. Use account edit/archive, snapshot edit or deletion to correct the appropriate record.
4. The Wealth chart combines manual balances, derived investments and owed balances. Recording a repayment changes outstanding owed money. Update a manual bank snapshot separately when you want Wealth to reflect a new bank balance.

[Investments page](../../frontend/src/pages/InvestmentsPage.tsx) · [Wealth page](../../frontend/src/pages/WealthPage.tsx) · [Valuation](../../backend/app/services/investment_valuation_service.py) · [Wealth aggregation](../../backend/app/services/wealth_service.py)

## 7. Review the month, organise data and export

- **Dashboard** uses the selected month for income, personal spending, reimbursements, net investment activity and goals. Open a spending category to inspect underlying expenses. Follow-ups include uncategorised transactions and manual accounts missing a selected-month balance. Adjust trip savings for that month from the cashflow panel. Change the default goals in **Settings**.
- **Categories** manages categories used by Transactions and reporting. Before deleting one in use, preview affected transactions and replace the category or resolve the affected rows individually. Archive when you want to stop offering it for future entry while keeping existing references.
- **Export** downloads personal JSON. Transactions and Owed provide scoped CSV exports on desktop. Restoration is separate tooling. **Settings → Danger zone** handles confirmed account deletion through the account API.

[Dashboard](../../frontend/src/pages/DashboardPage.tsx) · [Categories](../../frontend/src/components/categories/TransactionCategoriesPanel.tsx) · [Export](../../frontend/src/pages/ExportPage.tsx) · [Settings](../../frontend/src/pages/SettingsPage.tsx)
