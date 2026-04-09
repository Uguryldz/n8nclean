/**
 * @file sso-oidc-bootstrap.ts
 *
 * [U_Utils customize] License-bypass bootstrap for OIDC SSO.
 *
 * Why this file exists:
 *   - The upstream `OidcModule` is decorated with
 *     `@BackendModule({ name: 'sso-oidc', licenseFlag: 'feat:oidc', ... })`.
 *   - At startup, `ModuleRegistry.initModules()` checks the license flag and
 *     SKIPS the module's `init()` when `feat:oidc` is unlicensed.
 *   - That `init()` is the only place where `OidcService.init()` is called.
 *
 * Difference vs. External Secrets / Source Control / SAML bootstrap:
 *   - The upstream OIDC controller (`oidc.controller.ee.ts`) carries
 *     `@Licensed('feat:oidc')` decorators on every route. We CANNOT import
 *     it because the decorators would register `feat:oidc` as a route-level
 *     license requirement and the framework's
 *     `ControllerRegistry.createLicenseMiddleware` would 403 every request.
 *   - Instead, we register a license-free OIDC controller from
 *     `packages/cli/src/controllers/oidc.controller.ts`. That file is
 *     imported via cli's normal `registerAdditionalControllers` flow in
 *     `commands/start.ts` (server.ts side), NOT from this bootstrap.
 *   - This bootstrap therefore only handles the SERVICE init half — it
 *     does NOT import any controller.
 *
 * What this file does NOT do:
 *   - Does NOT modify any `.ee.` file. It imports `OidcService` from the
 *     upstream `.ee` file as a class reference for DI lookup.
 *   - Does NOT touch any `license`-named file.
 *
 * See `U_Utils/categories/backend.md`,
 * `packages/cli/src/controllers/oidc.controller.ts` (the rewrite),
 * and the controller registration site in
 * `packages/cli/src/server.ts` (registerAdditionalControllers).
 */
import { Container } from '@n8n/di';

let bootstrapped = false;

export async function bootstrapOidcSso(): Promise<void> {
	if (bootstrapped) return;
	bootstrapped = true;

	// Look up the upstream OidcService via DI and run its `init()`. The
	// service loads OIDC config from the DB, builds the openid-client
	// instance for token exchange, and (when OIDC is the active auth
	// method) wires the auth handler.
	const { OidcService } = await import('@/modules/sso-oidc/oidc.service.ee');
	await Container.get(OidcService).init();
}
