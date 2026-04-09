# @u-customize/module

License-free reimplementations of upstream enterprise (`.ee`) files.

## Purpose

Upstream `.ee` files contain license-state enforcement (quota checks, role licensing, feature gating). We cannot modify those files directly — that would mean touching license protection on enterprise code. Instead, this package contains **independent rewrites** with clean dependencies and no license coupling.

## Rules

1. **No license imports.** This package must never import `LicenseState`, `License`, `UNLIMITED_LICENSE_QUOTA`, or any license-adjacent symbol.
2. **Clean deps only.** Only depends on public `@n8n/*` workspace packages and `n8n-workflow`. Never depends on the `n8n` (cli) package.
3. **File naming.** The `.ee` suffix is removed. Example: `project.service.ee.ts` → `project.service.ts`.
4. **Same public interface** as the original, so callers (controllers, other services) can swap the import with minimal churn.
5. **Collaborators via DI.** Cli-internal collaborators (workflow service, credentials service, folder service, etc.) that the original pulls via lazy imports are NOT imported here. They are passed in through a `setCollaborators()` method, so this package stays buildable without cli.

## Contents

| File | Replaces | Status |
|------|----------|--------|
| [src/services/project.service.ts](src/services/project.service.ts) | `packages/cli/src/services/project.service.ee.ts` | Staged — not wired yet |

## Wiring

These files are **staged** — they exist in this package but are not yet consumed by cli. To wire a customized service in:

1. In the cli consumer (e.g. `packages/cli/src/controllers/project.controller.ts`), change the import from `@/services/project.service.ee` to `@u-customize/module`.
2. Provide cli-internal collaborators via `service.setCollaborators({ ... })` during bootstrap (e.g. in the module init).
3. Add `@u-customize/module` as a dependency of `packages/cli/package.json`.
4. Record the wire-up in `U_Utils/categories/backend.md`.

See `U_Utils/` at the repository root for the full customization log.
