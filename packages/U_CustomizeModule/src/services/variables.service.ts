/**
 * @file variables.service.ts
 *
 * License-free reimplementation of
 * `packages/cli/src/environments.ee/variables/variables.service.ee.ts`.
 *
 * Differences from the upstream `.ee` version:
 * - No `LicenseState` import. No `isVariablesLicensed()` / `getMaxVariables()`.
 * - No `canCreateNewVariable()` gate. Creation is always allowed; quotas are
 *   removed entirely (the only authorization layers are user / project scopes).
 * - No `FeatureNotLicensedError` import.
 * - Cli-internal collaborators (`CacheService`, `EventService`, project scope
 *   checks) are provided via `setCollaborators()` instead of `@/...` imports,
 *   so this package builds standalone without depending on the cli package.
 *
 * Public surface mirrors the original closely enough that
 * `variables.controller.ts` can swap to this service in one line plus a wiring
 * step that injects the collaborators from cli's DI container.
 */
import {
	type CreateVariableRequestDto,
	type UpdateVariableRequestDto,
	NEW_VARIABLE_KEY_REGEX,
} from '@n8n/api-types';
import { generateNanoId, VariablesRepository, type User, type Variables } from '@n8n/db';
import { Service } from '@n8n/di';
import { hasGlobalScope, type Scope } from '@n8n/permissions';
import { UserError } from 'n8n-workflow';

// --- Local error classes -----------------------------------------------------
// The original file imports BadRequestError / ForbiddenError / NotFoundError
// from `@/errors/...` (cli-internal). We redefine thin versions here so this
// package stays independent of cli. Cli's controller layer maps them to HTTP
// responses via the `httpStatusCode` field.

export class VariableNotFoundError extends UserError {
	readonly httpStatusCode = 404;
	constructor(id: string) {
		super(`Variable with id ${id} not found`);
	}
}

export class VariableForbiddenError extends UserError {
	readonly httpStatusCode = 403;
}

export class VariableCountLimitReachedError extends UserError {
	readonly httpStatusCode = 400;
}

export class VariableValidationError extends UserError {
	readonly httpStatusCode = 400;
}

// --- Project scope service contract ------------------------------------------
// Kept minimal — only what this service calls. Provided by cli at wire-up.
// Compatible with both cli's `ProjectService` and the customize-module
// `ProjectService` rewrite.

interface ProjectScopeServiceLike {
	getProjectIdsWithScope(user: User, scopes: Scope[]): Promise<string[]>;
	getProjectWithScope(user: User, projectId: string, scopes: Scope[]): Promise<unknown>;
}

interface CacheServiceLike {
	get<T = unknown>(
		key: string,
		opts?: {
			fallbackValue?: T;
			refreshFn?: (key: string) => Promise<T | undefined>;
		},
	): Promise<T | undefined>;
	set(key: string, value: unknown, ttl?: number): Promise<void>;
}

interface EventServiceLike {
	emit(eventName: 'variable-created' | 'variable-updated' | 'variable-deleted', payload: unknown): void;
}

export interface VariablesServiceCollaborators {
	projectService: ProjectScopeServiceLike;
	cacheService?: CacheServiceLike;
	eventService?: EventServiceLike;
}

const projectVariableScopes: Partial<Record<Scope, Scope>> = {
	'variable:list': 'projectVariable:list',
	'variable:read': 'projectVariable:read',
	'variable:create': 'projectVariable:create',
	'variable:update': 'projectVariable:update',
	'variable:delete': 'projectVariable:delete',
};

const CACHE_KEY = 'variables';

@Service()
export class VariablesService {
	private collaborators: VariablesServiceCollaborators | null = null;

	constructor(private readonly variablesRepository: VariablesRepository) {}

	/**
	 * Wire cli-internal collaborators. Must be called during bootstrap before
	 * any controller method runs.
	 */
	setCollaborators(collaborators: VariablesServiceCollaborators): void {
		this.collaborators = collaborators;
	}

	private requireCollaborators(): VariablesServiceCollaborators {
		if (!this.collaborators) {
			throw new UserError(
				'VariablesService collaborators are not wired. Call setCollaborators() during bootstrap.',
			);
		}
		return this.collaborators;
	}

	private async findAll(): Promise<Variables[]> {
		return await this.variablesRepository.find({ relations: ['project'] });
	}

	private async isAuthorizedForVariable(
		user: User,
		scope: Scope,
		projectId?: string,
	): Promise<boolean> {
		if (!projectId) {
			return hasGlobalScope(user, scope);
		}

		const projectVariableScope = projectVariableScopes[scope];
		if (!projectVariableScope) {
			throw new UserError(`No project variable scope mapping for scope "${scope}"`);
		}

		const { projectService } = this.requireCollaborators();
		const project = await projectService.getProjectWithScope(user, projectId, [
			projectVariableScope,
		]);
		return !!project;
	}

	async getAllCached(
		filters: { globalOnly: boolean } = { globalOnly: false },
	): Promise<Variables[]> {
		const { cacheService } = this.collaborators ?? {};
		let variables: Variables[];
		if (cacheService) {
			variables =
				(await cacheService.get<Variables[]>(CACHE_KEY, {
					refreshFn: async () => await this.findAll(),
				})) ?? [];
		} else {
			variables = await this.findAll();
		}

		if (filters.globalOnly) {
			return variables.filter((v) => !v.project);
		}
		return variables;
	}

	async getCached(id: string): Promise<Variables | null> {
		const variables = await this.getAllCached();
		return variables.find((v) => v.id === id) ?? null;
	}

	async updateCache(): Promise<void> {
		const { cacheService } = this.collaborators ?? {};
		if (!cacheService) return;
		const variables = await this.findAll();
		await cacheService.set(CACHE_KEY, variables);
	}

	async getAllForUser(
		user: User,
		filter: { state?: 'empty'; projectId?: string | null } = {},
	): Promise<Variables[]> {
		const allCachedVariables = await this.getAllCached();
		const canListGlobalVariables = hasGlobalScope(user, 'variable:list');

		const { projectService } = this.requireCollaborators();
		const projectIds = await projectService.getProjectIdsWithScope(user, [
			'projectVariable:list',
		]);

		const userHasAccess = (variable: Variables) =>
			(!variable.project && canListGlobalVariables) ||
			(variable.project && projectIds.includes(variable.project.id));

		const stateAndProjectFilter = (variable: Variables) =>
			(filter.state !== 'empty' || variable.value === '') &&
			(typeof filter.projectId === 'undefined' ||
				(variable.project?.id ?? null) === filter.projectId);

		return allCachedVariables.filter(
			(variable) => userHasAccess(variable) && stateAndProjectFilter(variable),
		);
	}

	async getForUser(
		user: User,
		variableId: string,
		scope: Scope = 'variable:read',
	): Promise<Variables | null> {
		const variable = await this.getCached(variableId);
		if (!variable) return null;

		const userHasAccess = await this.isAuthorizedForVariable(user, scope, variable.project?.id);
		if (!userHasAccess) {
			throw new VariableForbiddenError('You are not allowed to access this variable');
		}
		return variable;
	}

	async deleteForUser(user: User, id: string): Promise<void> {
		const existingVariable = await this.getCached(id);

		const userHasRight = await this.isAuthorizedForVariable(
			user,
			'variable:delete',
			existingVariable?.project?.id,
		);
		if (!userHasRight) {
			throw new VariableForbiddenError('You are not allowed to delete this variable');
		}

		await this.delete(id);

		const { eventService } = this.collaborators ?? {};
		eventService?.emit('variable-deleted', {
			user: {
				id: user.id,
				email: user.email,
				firstName: user.firstName,
				lastName: user.lastName,
				role: user.role,
			},
			variableId: id,
			variableKey: existingVariable?.key ?? '',
			...(existingVariable?.project?.id && { projectId: existingVariable.project.id }),
		});
	}

	async delete(id: string): Promise<void> {
		await this.variablesRepository.delete(id);
		await this.updateCache();
	}

	async deleteByIds(ids: string[]): Promise<void> {
		await this.variablesRepository.deleteByIds(ids);
		await this.updateCache();
	}

	async validateUniqueVariable(key: string, projectId?: string, id?: string): Promise<void> {
		const existingVariablesByKey = (await this.getAllCached()).filter(
			(v) => v.key === key && (!id || v.id !== id),
		);
		if (!projectId && existingVariablesByKey.find((v) => !v.project)) {
			throw new VariableCountLimitReachedError(
				`A global variable with key "${key}" already exists`,
			);
		}
		if (projectId && existingVariablesByKey.find((v) => v.project?.id === projectId)) {
			throw new VariableCountLimitReachedError(
				`A variable with key "${key}" already exists in the specified project`,
			);
		}
	}

	async create(user: User, variable: CreateVariableRequestDto): Promise<Variables> {
		const userHasRight = await this.isAuthorizedForVariable(
			user,
			'variable:create',
			variable.projectId,
		);
		if (!userHasRight) {
			throw new VariableForbiddenError(
				`You are not allowed to create a variable${variable.projectId ? ' in this project' : ''}`,
			);
		}

		// NOTE: license/quota gate intentionally removed in this rewrite.
		await this.validateUniqueVariable(variable.key, variable.projectId);

		const saveResult = await this.variablesRepository.save(
			{
				...variable,
				project: variable.projectId ? { id: variable.projectId } : null,
				id: generateNanoId(),
			},
			{ transaction: false },
		);

		const { eventService } = this.collaborators ?? {};
		eventService?.emit('variable-created', {
			user: {
				id: user.id,
				email: user.email,
				firstName: user.firstName,
				lastName: user.lastName,
				role: user.role,
			},
			variableId: saveResult.id,
			variableKey: saveResult.key,
			...(variable.projectId && { projectId: variable.projectId }),
		});
		await this.updateCache();
		return saveResult;
	}

	async update(
		user: User,
		id: string,
		variable: UpdateVariableRequestDto,
	): Promise<Variables> {
		const existingVariable = await this.getCached(id);
		if (!existingVariable) {
			throw new VariableNotFoundError(id);
		}

		const userHasRightOnExistingVariable = await this.isAuthorizedForVariable(
			user,
			'variable:update',
			existingVariable?.project?.id,
		);
		if (!userHasRightOnExistingVariable) {
			throw new VariableForbiddenError('You are not allowed to update this variable');
		}

		const isChangingLegacyInvalidVariableKeyToNewInvalidOne =
			variable.key &&
			variable.key !== existingVariable.key &&
			!NEW_VARIABLE_KEY_REGEX.test(variable.key);
		if (isChangingLegacyInvalidVariableKeyToNewInvalidOne) {
			throw new VariableValidationError(
				"When changing the variable key, it can only contain letters, numbers, and underscores (A-Za-z0-9_). Existing keys that don't follow this rule can be kept as-is for backwards-compatibility",
			);
		}

		// projectId can be undefined (keep), null (move to global), or string (move to project)
		let newProjectId = existingVariable.project?.id;
		if (typeof variable.projectId !== 'undefined') {
			newProjectId = variable.projectId ?? undefined;
		}

		if (existingVariable?.project?.id !== newProjectId) {
			const userHasRightOnNewProject = await this.isAuthorizedForVariable(
				user,
				'variable:update',
				newProjectId,
			);
			if (!userHasRightOnNewProject) {
				throw new VariableForbiddenError(
					`You are not allowed to move this variable to ${variable.projectId ? 'the specified project' : 'the global scope'}`,
				);
			}
		}

		if (variable.key) {
			await this.validateUniqueVariable(variable.key, newProjectId, id);
		}

		await this.variablesRepository.update(id, {
			key: variable.key,
			value: variable.value,
			...(typeof variable.projectId !== 'undefined'
				? { project: variable.projectId ? { id: variable.projectId } : null }
				: {}),
		});

		const { eventService } = this.collaborators ?? {};
		eventService?.emit('variable-updated', {
			user: {
				id: user.id,
				email: user.email,
				firstName: user.firstName,
				lastName: user.lastName,
				role: user.role,
			},
			variableId: id,
			variableKey: variable.key ?? existingVariable.key,
			...(newProjectId && { projectId: newProjectId }),
		});
		await this.updateCache();
		return (await this.getCached(id))!;
	}
}
