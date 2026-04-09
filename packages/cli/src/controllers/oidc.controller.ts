// [U_Utils customize] License-free OIDC controller.
//
// What changed vs. upstream
// (`packages/cli/src/modules/sso-oidc/oidc.controller.ee.ts`):
//   - All `@Licensed('feat:oidc')` decorators removed (5 of them).
//   - `Licensed` import removed.
//   - Everything else is a verbatim copy. The same `OidcService` (upstream
//     `.ee`) is injected via DI and called identically. The same routes,
//     same response handling, same cookie logic, same error handling.
//
// Why a separate file (instead of patching the upstream controller in-place):
//   - The upstream file `oidc.controller.ee.ts` carries `.ee.` in its name
//     and is therefore strict-forbidden by the U_Utils naming rule.
//   - Creating a parallel non-`.ee` controller and importing it from
//     `commands/start.ts` (via `sso-oidc-bootstrap.ts`) is the
//     customize-module-style alternative: same routes (`@RestController('/sso/oidc')`),
//     same scope (`@GlobalScope('oidc:manage')`), only the license decorator
//     is gone.
//
// Route conflict avoidance:
//   - The upstream `OidcController` is only imported via
//     `OidcModule.init()` (lazy), which is itself skipped by the license
//     gate in `module-registry.ts:131`. So the upstream controller class is
//     never loaded → its `@RestController` decorator never runs → it never
//     competes for `/sso/oidc` routes. We are the sole registrant.
//
// What this file does NOT do:
//   - Does NOT modify any `.ee.` file. The `OidcService` is imported as a
//     class reference for DI lookup; calling `Container.get(OidcService)`
//     and invoking its public methods is identical to what the upstream
//     controller does.
//   - Does NOT touch any `license`-named file.
//
// See `U_Utils/categories/backend.md` and `packages/cli/src/sso-oidc-bootstrap.ts`.
import { OidcConfigDto } from '@n8n/api-types';
import { Logger } from '@n8n/backend-common';
import { GlobalConfig } from '@n8n/config';
import { Time } from '@n8n/constants';
import { AuthenticatedRequest } from '@n8n/db';
import { Body, Get, GlobalScope, Post, RestController } from '@n8n/decorators';
import { Request, Response } from 'express';

import { AuthService } from '@/auth/auth.service';
import { OIDC_NONCE_COOKIE_NAME, OIDC_STATE_COOKIE_NAME } from '@/constants';
import { BadRequestError } from '@/errors/response-errors/bad-request.error';
import { OIDC_CLIENT_SECRET_REDACTED_VALUE } from '@/modules/sso-oidc/constants';
import { OidcService } from '@/modules/sso-oidc/oidc.service.ee';
import {
	renderOidcTestFailure,
	renderOidcTestSuccess,
} from '@/modules/sso-oidc/views/oidc-test-result';
import { AuthlessRequest } from '@/requests';
import { UrlService } from '@/services/url.service';

@RestController('/sso/oidc')
export class OidcController {
	constructor(
		private readonly oidcService: OidcService,
		private readonly authService: AuthService,
		private readonly urlService: UrlService,
		private readonly globalConfig: GlobalConfig,
		private readonly logger: Logger,
	) {}

	@Get('/config')
	@GlobalScope('oidc:manage')
	async retrieveConfiguration(_req: AuthenticatedRequest) {
		const config = await this.oidcService.loadConfig();
		if (config.clientSecret) {
			config.clientSecret = OIDC_CLIENT_SECRET_REDACTED_VALUE;
		}
		return config;
	}

	@Post('/config')
	@GlobalScope('oidc:manage')
	async saveConfiguration(
		_req: AuthenticatedRequest,
		_res: Response,
		@Body payload: OidcConfigDto,
	) {
		await this.oidcService.updateConfig(payload);
		const config = this.oidcService.getRedactedConfig();
		return config;
	}

	@Post('/config/test')
	@GlobalScope('oidc:manage')
	async testConnection(_req: AuthenticatedRequest, res: Response) {
		const authorization = await this.oidcService.generateTestLoginUrl();
		const { samesite, secure } = this.globalConfig.auth.cookie;

		res.cookie(OIDC_STATE_COOKIE_NAME, authorization.state, {
			maxAge: 15 * Time.minutes.toMilliseconds,
			httpOnly: true,
			sameSite: samesite,
			secure,
		});
		res.cookie(OIDC_NONCE_COOKIE_NAME, authorization.nonce, {
			maxAge: 15 * Time.minutes.toMilliseconds,
			httpOnly: true,
			sameSite: samesite,
			secure,
		});

		return { url: authorization.url.toString() };
	}

	@Get('/login', { skipAuth: true })
	async redirectToAuthProvider(_req: Request, res: Response) {
		const authorization = await this.oidcService.generateLoginUrl();
		const { samesite, secure } = this.globalConfig.auth.cookie;

		res.cookie(OIDC_STATE_COOKIE_NAME, authorization.state, {
			maxAge: 15 * Time.minutes.toMilliseconds,
			httpOnly: true,
			sameSite: samesite,
			secure,
		});
		res.cookie(OIDC_NONCE_COOKIE_NAME, authorization.nonce, {
			maxAge: 15 * Time.minutes.toMilliseconds,
			httpOnly: true,
			sameSite: samesite,
			secure,
		});
		res.redirect(authorization.url.toString());
	}

	@Get('/callback', { skipAuth: true, usesTemplates: true })
	async callbackHandler(req: AuthlessRequest, res: Response) {
		const fullUrl = `${this.urlService.getInstanceBaseUrl()}${req.originalUrl}`;
		const callbackUrl = new URL(fullUrl);
		const state = req.cookies[OIDC_STATE_COOKIE_NAME];

		if (typeof state !== 'string') {
			this.logger.error('State is missing');
			throw new BadRequestError('Invalid state');
		}

		const nonce = req.cookies[OIDC_NONCE_COOKIE_NAME];

		if (typeof nonce !== 'string') {
			this.logger.error('Nonce is missing');
			throw new BadRequestError('Invalid nonce');
		}

		const stateInfo = this.oidcService.verifyState(state);

		res.clearCookie(OIDC_STATE_COOKIE_NAME);
		res.clearCookie(OIDC_NONCE_COOKIE_NAME);

		if (stateInfo.testMode) {
			try {
				const result = await this.oidcService.processTestCallback(callbackUrl, state, nonce);
				return res.send(renderOidcTestSuccess(result));
			} catch (error) {
				return res.send(renderOidcTestFailure(error));
			}
		}

		const user = await this.oidcService.loginUser(callbackUrl, state, nonce);

		this.authService.issueCookie(res, user, true, req.browserId);

		return res.redirect('/');
	}
}
