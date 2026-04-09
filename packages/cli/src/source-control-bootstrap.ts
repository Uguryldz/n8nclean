/**
 * @file source-control-bootstrap.ts
 *
 * [U_Utils customize] License-bypass bootstrap for the Source Control
 * (Environments) feature.
 *
 * Why this file exists:
 *   - The upstream `SourceControlModule` (in
 *     `packages/cli/src/modules/source-control.ee/source-control.module.ts`)
 *     is decorated with
 *     `@BackendModule({ name: 'source-control', licenseFlag: 'feat:sourceControl', instanceTypes: ['main'] })`.
 *   - At startup, `ModuleRegistry.initModules()` checks the license flag and
 *     SKIPS the module's `init()` when the instance is not licensed.
 *   - That `init()` is the only place where the Source Control controller
 *     gets imported (it's lazy-loaded via `await import` inside `init()`)
 *     and where `SourceControlService.start()` is called, so without it
 *     the `/source-control/*` routes never bind to Express and the service
 *     is never warmed up.
 *
 * What this file does:
 *   - It calls the EXACT same code path as `SourceControlModule.init()`,
 *     just from outside the license-gated `initModules()` flow.
 *   - It imports the upstream controller (triggering its `@RestController`
 *     decorator side-effect so the framework binds the routes), then
 *     calls `SourceControlService.start()`.
 *
 * What this file does NOT do:
 *   - It does NOT modify any `.ee.` file. It only IMPORTS from them.
 *   - It does NOT touch any `license`-named file.
 *   - It does NOT add a whitelist or central bypass to `module-registry.ts`
 *     or `controller.registry.ts`.
 *
 * Why this is safe:
 *   - When the module's `init()` is skipped by the license gate, NONE of the
 *     Source Control controllers are imported, so their `@RestController`
 *     decorators never run and we are the sole registrant for `/source-control/*`.
 *   - `SourceControlService.start()` is idempotent in practice: it reads
 *     preferences from the DB, sets up an empty/connected state, and is
 *     safe to call once at boot.
 *   - The `bootstrapped` guard prevents accidental re-bootstrap.
 *
 * Instance type filter:
 *   - Upstream module declares `instanceTypes: ['main']`. We only call this
 *     bootstrap from `commands/start.ts`, which IS the main instance command,
 *     so the filter is implicitly respected. Worker and webhook commands do
 *     NOT call this bootstrap (and source control source/sync logic isn't
 *     used in those contexts anyway).
 *
 * Call site: `packages/cli/src/commands/start.ts`, immediately after the
 * External Secrets bootstrap call. See `U_Utils/categories/backend.md` for
 * the broader rationale.
 */
import { Container } from '@n8n/di';

let bootstrapped = false;

export async function bootstrapSourceControl(): Promise<void> {
	if (bootstrapped) return;
	bootstrapped = true;

	// 1) Import the upstream controller so its `@RestController` decorator
	//    runs and the framework registers the route metadata. This import
	//    does NOT modify the file — it only executes the decorator
	//    side-effects, which is exactly what the upstream `init()` does.
	await import('@/modules/source-control.ee/source-control.controller.ee');

	// 2) Look up the service via DI and start it. The service reads its
	//    preferences from the DB on `start()`; calling once here is enough.
	const { SourceControlService } = await import(
		'@/modules/source-control.ee/source-control.service.ee'
	);
	await Container.get(SourceControlService).start();
}
