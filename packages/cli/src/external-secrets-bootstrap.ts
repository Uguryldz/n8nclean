/**
 * @file external-secrets-bootstrap.ts
 *
 * [U_Utils customize] License-bypass bootstrap for the External Secrets feature.
 *
 * Why this file exists:
 *   - The upstream `ExternalSecretsModule` (in
 *     `packages/cli/src/modules/external-secrets.ee/external-secrets.module.ts`)
 *     is decorated with `@BackendModule({ licenseFlag: 'feat:externalSecrets' })`.
 *   - At startup, `ModuleRegistry.initModules()` checks the license flag and
 *     SKIPS the module's `init()` when the instance is not licensed.
 *   - That `init()` is the only place where the External Secrets controllers
 *     get imported (the controllers are lazy-loaded via `await import` inside
 *     `init()`), so without it the `/external-secrets/*` routes never bind to
 *     Express and the `ExternalSecretsManager` is never started.
 *
 * What this file does:
 *   - It calls the EXACT same code path as `ExternalSecretsModule.init()`,
 *     just from outside the license-gated `initModules()` flow.
 *   - It imports the upstream controllers (triggering their `@RestController`
 *     decorator side-effects so the framework binds the routes), then
 *     instantiates the manager and wires it into the `ExternalSecretsProxy`.
 *
 * What this file does NOT do:
 *   - It does NOT modify any `.ee.` file. It only IMPORTS from them, which
 *     is the same thing the upstream module already does and the same thing
 *     other parts of cli (workflow-helpers, source-control, scaling) do for
 *     other `.ee.` services.
 *   - It does NOT touch any `license`-named file. License state is still read
 *     and exposed normally; we just decline to honor its verdict for this
 *     specific module's startup gating.
 *   - It does NOT add a whitelist or central bypass to `module-registry.ts`
 *     or `controller.registry.ts`. The intervention is local to this single
 *     bootstrap.
 *
 * Why this is safe:
 *   - When the module's `init()` is skipped by the license gate, NONE of the
 *     External Secrets controllers are imported, so their `@RestController`
 *     decorators never run and they never compete for the `/external-secrets`
 *     routes. We are the sole registrant.
 *   - The manager (`ExternalSecretsManager`) is idempotent — its `init()` has
 *     an `initialized` guard.
 *   - The proxy (`ExternalSecretsProxy` from `n8n-core`) only stores the
 *     manager reference; calling `setManager` twice would just overwrite it.
 *
 * Call site: `packages/cli/src/commands/start.ts`, immediately after
 * `await this.moduleRegistry.initModules(...)`. See
 * `U_Utils/categories/backend.md` for the broader rationale.
 */
import { Container } from '@n8n/di';

let bootstrapped = false;

export async function bootstrapExternalSecrets(): Promise<void> {
	if (bootstrapped) return;
	bootstrapped = true;

	// 1) Import the upstream controllers so their `@RestController` decorators
	//    run and the framework registers the route metadata. These imports do
	//    NOT modify the files — they only execute their top-level decorator
	//    side-effects, which is exactly what the upstream `init()` does.
	await import('@/modules/external-secrets.ee/external-secrets.controller.ee');
	await import('@/modules/external-secrets.ee/external-secrets-settings.controller.ee');
	await import('@/modules/external-secrets.ee/secrets-providers-types.controller.ee');
	await import('@/modules/external-secrets.ee/secrets-providers-connections.controller.ee');
	await import('@/modules/external-secrets.ee/secrets-providers-completions.controller.ee');
	await import('@/modules/external-secrets.ee/secrets-providers-project.controller.ee');

	// 2) Instantiate the manager via DI and run its `init()`. The manager has
	//    its own `initialized` guard, so calling this twice is harmless.
	const { ExternalSecretsManager } = await import(
		'@/modules/external-secrets.ee/external-secrets-manager.ee'
	);
	const { ExternalSecretsProxy } = await import('n8n-core');

	const externalSecretsManager = Container.get(ExternalSecretsManager);
	const externalSecretsProxy = Container.get(ExternalSecretsProxy);

	await externalSecretsManager.init();
	externalSecretsProxy.setManager(externalSecretsManager);
}
