// [U_Utils customize] License-bypass middleware rewrite for SAML.
//
// Upstream behavior:
//   - `samlLicensedMiddleware` rejected the request with 403 unless
//     `isSamlLicensed()` returned true.
//   - `samlLicensedAndEnabledMiddleware` rejected unless BOTH licensed AND
//     enabled (config-level toggle by the admin).
//
// What changed:
//   - The license half of both checks is removed. SAML is now treated as
//     always-licensed by these middlewares.
//   - `samlLicensedAndEnabledMiddleware` still enforces the admin's enabled
//     toggle (you can save SAML config but disable it before going live), so
//     SP-initiated SSO still requires the admin to flip the switch in
//     `/sso/saml/config/toggle`.
//   - `samlLicensedMiddleware` becomes a pass-through. The endpoints it
//     guards (`/config`, `/config/test`, `/acs`) all also have
//     `@GlobalScope('saml:manage')` decorators, so unauthorized callers
//     are still rejected by the scope check — only the license gate is gone.
//
// Why this file is editable:
//   - File name `saml-enabled-middleware.ts` — no `.ee.` in name.
//   - Folder name `sso-saml/middleware` — no `.ee` in folder.
//   - Strict naming rule: clean.
//
// `isSamlLicensed` / `isSamlLicensedAndEnabled` are NO LONGER imported here
// since neither helper is called any more. The helpers themselves stay in
// `sso.ee/sso-helpers.ts` and continue to be used elsewhere (telemetry,
// frontend bridge, etc.); we just decline to honor their verdict in this
// middleware.
//
// See `U_Utils/categories/backend.md` and `packages/cli/src/sso-saml-bootstrap.ts`.
import type { RequestHandler } from 'express';

import { isSamlCurrentAuthenticationMethod, isSamlLoginEnabled } from '@/sso.ee/sso-helpers';

export const samlLicensedAndEnabledMiddleware: RequestHandler = (_, res, next) => {
	// [U_Utils customize] Upstream check was
	// `isSamlLoginEnabled() && isSamlLicensed() && isSamlCurrentAuthenticationMethod()`.
	// The license half is removed. Enabled-toggle and current-auth-method
	// checks remain — SP-initiated SSO still needs the admin to flip the
	// switch and select SAML as the active auth method.
	if (isSamlLoginEnabled() && isSamlCurrentAuthenticationMethod()) {
		next();
	} else {
		res.status(403).json({ status: 'error', message: 'SAML login is not enabled' });
	}
};

export const samlLicensedMiddleware: RequestHandler = (_, _res, next) => {
	// [U_Utils customize] No-op. License check removed; the routes this
	// middleware guards (`/config`, `/config/test`, `/acs`) all carry
	// `@GlobalScope('saml:manage')` for authorization.
	next();
};
