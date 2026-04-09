/**
 * @file variables.controller.ts
 *
 * License-free REST controller for `/variables`. Replaces the upstream
 * `packages/cli/src/environments.ee/variables/variables.controller.ee.ts` —
 * which sits behind `@Licensed('feat:variables')` — by delegating to the
 * customize-module `VariablesService` rewrite that has no quota / license
 * gates.
 *
 * Wiring: collaborators (CacheService, EventService, ProjectService) are
 * injected once in the constructor via `setCollaborators()`. We reuse the
 * upstream `ProjectService` for scope checks since that part is unchanged.
 *
 * See U_Utils/categories/backend.md for the broader rationale.
 */
import {
	CreateVariableRequestDto,
	UpdateVariableRequestDto,
	VariableListRequestDto,
} from '@n8n/api-types';
import { AuthenticatedRequest } from '@n8n/db';
import { Body, Delete, Get, Patch, Post, Query, RestController } from '@n8n/decorators';
import {
	VariablesService as CustomizeVariablesService,
	VariableForbiddenError,
	VariableNotFoundError as CustomizeVariableNotFoundError,
	VariableCountLimitReachedError as CustomizeVariableCountLimitReachedError,
	VariableValidationError as CustomizeVariableValidationError,
} from '@u-customize/module';
import type { Response } from 'express';

import { BadRequestError } from '@/errors/response-errors/bad-request.error';
import { ForbiddenError } from '@/errors/response-errors/forbidden.error';
import { NotFoundError } from '@/errors/response-errors/not-found.error';
import { EventService } from '@/events/event.service';
import { CacheService } from '@/services/cache/cache.service';
import { ProjectService } from '@/services/project.service.ee';

@RestController('/variables')
export class VariablesController {
	constructor(
		private readonly variablesService: CustomizeVariablesService,
		projectService: ProjectService,
		cacheService: CacheService,
		eventService: EventService,
	) {
		// One-time wiring of cli-internal collaborators on the customize service.
		// Safe to call repeatedly — DI gives us a singleton instance.
		this.variablesService.setCollaborators({
			projectService,
			cacheService,
			eventService,
		});
	}

	@Get('/')
	async getVariables(
		req: AuthenticatedRequest,
		_res: unknown,
		@Query query: VariableListRequestDto,
	) {
		return await this.variablesService.getAllForUser(req.user, query);
	}

	@Post('/')
	async createVariable(
		req: AuthenticatedRequest,
		_res: Response,
		@Body payload: CreateVariableRequestDto,
	) {
		try {
			return await this.variablesService.create(req.user, payload);
		} catch (error) {
			throw mapCustomizeError(error);
		}
	}

	@Get('/:id')
	async getVariable(req: AuthenticatedRequest<{ id: string }>) {
		try {
			const variable = await this.variablesService.getForUser(req.user, req.params.id);
			if (variable === null) {
				throw new NotFoundError(`Variable with id ${req.params.id} not found`);
			}
			return variable;
		} catch (error) {
			throw mapCustomizeError(error);
		}
	}

	@Patch('/:id')
	async updateVariable(
		req: AuthenticatedRequest<{ id: string }>,
		_res: Response,
		@Body payload: UpdateVariableRequestDto,
	) {
		try {
			return await this.variablesService.update(req.user, req.params.id, payload);
		} catch (error) {
			throw mapCustomizeError(error);
		}
	}

	@Delete('/:id')
	async deleteVariable(req: AuthenticatedRequest<{ id: string }>) {
		try {
			await this.variablesService.deleteForUser(req.user, req.params.id);
			return true;
		} catch (error) {
			throw mapCustomizeError(error);
		}
	}
}

/**
 * Map customize-module domain errors (which only carry an `httpStatusCode`
 * field) to cli's HTTP response error classes so the framework returns the
 * correct status code and JSON body.
 */
function mapCustomizeError(error: unknown): unknown {
	if (error instanceof CustomizeVariableNotFoundError) {
		return new NotFoundError(error.message);
	}
	if (error instanceof VariableForbiddenError) {
		return new ForbiddenError(error.message);
	}
	if (
		error instanceof CustomizeVariableCountLimitReachedError ||
		error instanceof CustomizeVariableValidationError
	) {
		return new BadRequestError(error.message);
	}
	return error;
}
