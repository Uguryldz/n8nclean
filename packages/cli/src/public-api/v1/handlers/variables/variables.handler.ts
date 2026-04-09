// [U_Utils customize] Public API for `/variables`. Rewired to use the
// license-free VariablesController + customize-module VariablesService.
// The upstream `.ee` controller is no longer imported anywhere — keeping that
// invariant matters because the framework binds routes by side-effect when
// `@RestController` runs at module-eval time. Importing the EE file here would
// silently re-register `/variables` and conflict with our new controller.
//
// `isLicensed('feat:variables')` middleware is removed for the same reason as
// the REST `@Licensed` decorator: variables are now license-free.
//
// See U_Utils/categories/backend.md.
import { CreateVariableRequestDto, UpdateVariableRequestDto } from '@n8n/api-types';
import type { AuthenticatedRequest } from '@n8n/db';
import { Container } from '@n8n/di';
import { VariablesService as CustomizeVariablesService } from '@u-customize/module';
import type { Response } from 'express';

import { VariablesController } from '@/controllers/variables.controller';
import type { VariablesRequest } from '@/requests';

import {
	apiKeyHasScopeWithGlobalScopeFallback,
	validCursor,
} from '../../shared/middlewares/global.middleware';
import { paginateArray } from '../../shared/services/pagination.service';

export = {
	createVariable: [
		apiKeyHasScopeWithGlobalScopeFallback({ scope: 'variable:create' }),
		async (req: AuthenticatedRequest, res: Response) => {
			const payload = CreateVariableRequestDto.safeParse(req.body);
			if (payload.error) {
				return res.status(400).json(payload.error.errors[0]);
			}
			await Container.get(VariablesController).createVariable(req, res, payload.data);

			return res.status(201).send();
		},
	],
	updateVariable: [
		apiKeyHasScopeWithGlobalScopeFallback({ scope: 'variable:update' }),
		async (req: AuthenticatedRequest<{ id: string }>, res: Response) => {
			const payload = UpdateVariableRequestDto.safeParse(req.body);
			if (payload.error) {
				return res.status(400).json(payload.error.errors[0]);
			}
			await Container.get(VariablesController).updateVariable(req, res, payload.data);

			return res.status(204).send();
		},
	],
	deleteVariable: [
		apiKeyHasScopeWithGlobalScopeFallback({ scope: 'variable:delete' }),
		async (req: AuthenticatedRequest<{ id: string }>, res: Response) => {
			await Container.get(VariablesController).deleteVariable(req);

			return res.status(204).send();
		},
	],
	getVariables: [
		apiKeyHasScopeWithGlobalScopeFallback({ scope: 'variable:list' }),
		validCursor,
		async (req: VariablesRequest.GetAll, res: Response) => {
			const { offset = 0, limit = 100, projectId, state } = req.query;

			const variables = await Container.get(CustomizeVariablesService).getAllForUser(req.user, {
				state,
				projectId: projectId === 'null' ? null : projectId,
			});

			return res.json(paginateArray(variables, { offset, limit }));
		},
	],
};
