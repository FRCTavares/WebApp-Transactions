# Vault product reference

This reference describes Vault at repository main commit `5036ec0`, reviewed on 3 December 2026. It is based on routes, UI components, backend services, schemas and existing tests. The deployed revision and live account behavior were outside this review. Examples use fictional data.

Use the [screen and feature inventory](screens.md) to locate a capability, the [end-to-end flows](flows.md) to see how someone uses it, and the [data dependencies and change checks](dependencies.md) to understand what a change can affect. Keep the three pages aligned when changing a user flow or a financial definition. Link to the owning section from issues, PRs and Figma.

Francisco typically enters everyday transactions manually so he can choose descriptions and identify who owes what. Trading 212 is his regular file import. This describes one user's workflow. The inventory includes all supported import sources.

## Status to check before designing

| Status | Meaning |
| --- | --- |
| App | A screen or action is wired into the main branch UI. Availability can vary by device, sign-in or data state. |
| API or tooling | Implementation exists outside the standard app navigation. Check the owning route or command before proposing a new feature. |
| Draft | Work is under review. Verify its current PR and deployment status before using it as a product baseline. |

[Draft import PR #210](https://github.com/FRCTavares/WebApp-Transactions/pull/210) proposes batch-scoped Transactions review, bulk categorisation and a relationship-aware rollback preview and command. Main already has file preview, import history, batch row inspection and batch deletion. Compare proposals with both versions before opening another import issue. [Roadmap #196](https://github.com/FRCTavares/WebApp-Transactions/issues/196) tracks proposed improvements.

For layout and UI primitives, see the [frontend design system](../frontend-design-system.md). Use the [documentation index](../README.md) for operations, privacy, localization and browser support.
