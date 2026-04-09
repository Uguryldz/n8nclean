// [U_Utils customize] License-free LDAP controller.
//
// What changed vs. upstream
// (`packages/cli/src/modules/ldap.ee/ldap.controller.ee.ts`):
//   - All `@Licensed('feat:ldap')` decorators removed (5 of them).
//   - `Licensed` import removed.
//   - Everything else is a verbatim copy. Same `LdapService` (upstream
//     `.ee`) is injected via DI and called identically. Same routes, same
//     event emission, same scope guards.
//
// Why a separate file (instead of patching the upstream controller in-place):
//   - The upstream file `ldap.controller.ee.ts` carries `.ee.` in its name
//     and is therefore strict-forbidden by the U_Utils naming rule.
//   - Creating a parallel non-`.ee` controller and importing it from
//     `commands/start.ts` (via `sso-ldap-bootstrap.ts`) is the
//     customize-module-style alternative: same routes (`@RestController('/ldap')`),
//     same scopes, only the license decorator is gone.
//
// Route conflict avoidance:
//   - The upstream `LdapController` is only imported via `LdapModule.init()`
//     (lazy), which is itself skipped by the license gate. So the upstream
//     controller class is never loaded → its `@RestController` decorator
//     never runs → it never competes for `/ldap` routes. We are the sole
//     registrant.
//
// What this file does NOT do:
//   - Does NOT modify any `.ee.` file. The `LdapService` and `getLdapSynchronizations`
//     are imported as references; calling them is identical to what the
//     upstream controller does.
//   - Does NOT touch any `license`-named file.
//
// See `U_Utils/categories/backend.md` and `packages/cli/src/sso-ldap-bootstrap.ts`.
import { Get, Post, Put, RestController, GlobalScope } from '@n8n/decorators';
import pick from 'lodash/pick';

import { BadRequestError } from '@/errors/response-errors/bad-request.error';
import { EventService } from '@/events/event.service';
import { NON_SENSIBLE_LDAP_CONFIG_PROPERTIES } from '@/modules/ldap.ee/constants';
import { getLdapSynchronizations } from '@/modules/ldap.ee/helpers.ee';
import { LdapService } from '@/modules/ldap.ee/ldap.service.ee';
import { LdapConfiguration } from '@/modules/ldap.ee/types';

@RestController('/ldap')
export class LdapController {
	constructor(
		private readonly ldapService: LdapService,
		private readonly eventService: EventService,
	) {}

	@Get('/config')
	@GlobalScope('ldap:manage')
	async getConfig() {
		return await this.ldapService.loadConfig();
	}

	@Post('/test-connection')
	@GlobalScope('ldap:manage')
	async testConnection() {
		try {
			await this.ldapService.testConnection();
		} catch (error) {
			throw new BadRequestError((error as { message: string }).message);
		}
	}

	@Put('/config')
	@GlobalScope('ldap:manage')
	async updateConfig(req: LdapConfiguration.Update) {
		try {
			await this.ldapService.updateConfig(req.body);
		} catch (error) {
			throw new BadRequestError((error as { message: string }).message);
		}

		const data = await this.ldapService.loadConfig();

		this.eventService.emit('ldap-settings-updated', {
			userId: req.user.id,
			...pick(data, NON_SENSIBLE_LDAP_CONFIG_PROPERTIES),
		});

		return data;
	}

	@Get('/sync')
	@GlobalScope('ldap:sync')
	async getLdapSync(req: LdapConfiguration.GetSync) {
		const { page = '0', perPage = '20' } = req.query;
		return await getLdapSynchronizations(parseInt(page, 10), parseInt(perPage, 10));
	}

	@Post('/sync')
	@GlobalScope('ldap:sync')
	async syncLdap(req: LdapConfiguration.Sync) {
		try {
			await this.ldapService.runSync(req.body.type);
		} catch (error) {
			throw new BadRequestError((error as { message: string }).message);
		}
	}
}
