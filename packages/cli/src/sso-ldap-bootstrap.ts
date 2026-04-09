/**
 * @file sso-ldap-bootstrap.ts
 *
 * [U_Utils customize] License-bypass bootstrap for LDAP.
 *
 * Why this file exists:
 *   - The upstream `LdapModule` is decorated with
 *     `@BackendModule({ name: 'ldap', licenseFlag: 'feat:ldap', ... })`.
 *   - At startup, `ModuleRegistry.initModules()` checks the license flag and
 *     SKIPS the module's `init()` when `feat:ldap` is unlicensed.
 *   - The upstream `init()` body is just two lines: import the controller
 *     (skipped here — see below) and import the service to trigger its
 *     class-level `@AuthHandler()` decorator side-effect.
 *
 * Difference vs. SAML bootstrap:
 *   - The upstream LDAP controller (`ldap.controller.ee.ts`) carries
 *     `@Licensed('feat:ldap')` decorators on every route. We CANNOT import
 *     it because the decorators would register `feat:ldap` as a route-level
 *     license requirement and the framework's
 *     `ControllerRegistry.createLicenseMiddleware` would 403 every request.
 *   - Instead, we register a license-free LDAP controller from
 *     `packages/cli/src/controllers/ldap.controller.ts`. That file is
 *     imported via cli's normal `registerAdditionalControllers` flow in
 *     `commands/start.ts` (server.ts side), NOT from this bootstrap.
 *
 * What this bootstrap does:
 *   - Imports `LdapService` purely for the side-effect of running its
 *     class-level `@AuthHandler()` decorator. This registers LDAP as a
 *     password authentication provider in `AuthHandlerRegistry`. Without
 *     this side-effect, LDAP login would not be wired into the auth flow
 *     even if the controller works.
 *
 * What this file does NOT do:
 *   - Does NOT modify any `.ee.` file. It imports `LdapService` as a
 *     class reference; the import itself triggers the decorator side-effect,
 *     same as the upstream module.
 *   - Does NOT touch any `license`-named file.
 *
 * See `U_Utils/categories/backend.md`,
 * `packages/cli/src/controllers/ldap.controller.ts` (the rewrite),
 * and the controller registration site in
 * `packages/cli/src/server.ts` (registerAdditionalControllers).
 */

let bootstrapped = false;

export async function bootstrapLdapSso(): Promise<void> {
	if (bootstrapped) return;
	bootstrapped = true;

	// Import the upstream LdapService purely for the side-effect of running
	// its class-level `@AuthHandler()` decorator (registers LDAP as a
	// password auth provider). No method call needed — the upstream module
	// also just imports without invoking anything on the service.
	await import('@/modules/ldap.ee/ldap.service.ee');
}
