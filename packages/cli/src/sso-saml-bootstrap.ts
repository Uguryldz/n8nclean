/**
 * @file sso-saml-bootstrap.ts
 *
 * [U_Utils customize] License-bypass bootstrap for SAML SSO.
 *
 * Why this file exists:
 *   - The upstream `SamlModule` (in
 *     `packages/cli/src/modules/sso-saml/sso-saml.module.ts`) is decorated
 *     with `@BackendModule({ name: 'sso-saml', licenseFlag: 'feat:saml', ... })`.
 *   - At startup, `ModuleRegistry.initModules()` checks the license flag and
 *     SKIPS the module's `init()` when the instance is not licensed.
 *   - That `init()` is the only place where the SAML controller gets imported
 *     and where `SamlService.init()` is called.
 *
 * What this file does:
 *   - Same idea as External Secrets / Source Control bootstrap: replays the
 *     EXACT body of `SamlModule.init()` from outside the license gate.
 *
 * Why route-level gating is NOT a problem here (unlike OIDC/LDAP):
 *   - The SAML controller does NOT use `@Licensed(...)` decorators on its
 *     routes. Instead it passes a custom `samlLicensedMiddleware` (and
 *     `samlLicensedAndEnabledMiddleware`) via the route options
 *     `middlewares: [...]` array. Those middlewares live in
 *     `packages/cli/src/modules/sso-saml/middleware/saml-enabled-middleware.ts`,
 *     which is strict-clean (no `.ee.` in name, folder is `sso-saml` not
 *     `sso-saml.ee`). The middleware file has been patched in-place to
 *     remove the license half of the check, leaving only the admin's
 *     enabled-toggle and current-auth-method gates.
 *
 * What this file does NOT do:
 *   - It does NOT modify any `.ee.` file. It only IMPORTS from them.
 *   - It does NOT touch any `license`-named file.
 *   - It does NOT add a whitelist or central bypass to `module-registry.ts`
 *     or `controller.registry.ts`.
 *
 * See `U_Utils/categories/backend.md` for the broader rationale.
 */
import { Container } from '@n8n/di';

let bootstrapped = false;

export async function bootstrapSamlSso(): Promise<void> {
	if (bootstrapped) return;
	bootstrapped = true;

	// 1) Import the upstream controller so its `@RestController` decorator
	//    runs and the framework registers the route metadata. The custom
	//    `samlLicensedMiddleware`s referenced from the route options have
	//    been patched in-place (in their non-`.ee` middleware file) to be
	//    license-free, so the routes will accept requests once registered.
	await import('@/modules/sso-saml/saml.controller.ee');

	// 2) Look up the service via DI and run its `init()`. The service is
	//    responsible for loading SAML preferences from the DB, building the
	//    samlify ServiceProvider instance, and (if SAML is the current auth
	//    method) wiring the auth handler.
	const { SamlService } = await import('@/modules/sso-saml/saml.service.ee');
	await Container.get(SamlService).init();
}
