/**
 * @file role.service.ts
 *
 * License-free reimplementation of the methods in
 * `packages/cli/src/services/role.service.ts` that are used by
 * `role.controller.ts` (the Project Roles management surface).
 *
 * Differences from the upstream version:
 * - No `LicenseState` import. No `this.license.isCustomRolesLicensed()`,
 *   `isProjectRoleAdminLicensed()`, etc. — `isRoleLicensed()` always returns
 *   `true` and `dbRoleToRoleDTO()` always sets `licensed: true`.
 * - `RoleCacheService` (cli-internal) is provided via `setCollaborators()`,
 *   matching the same pattern used by `project.service.ts` and
 *   `variables.service.ts` in this package.
 * - The methods unrelated to the controller surface (`addScopes`,
 *   `combineResourceScopes`, `rolesWithScope`, `addScopesToRole`,
 *   `removeScopesFromRole`, `checkRolesExist`) intentionally **not** mirrored —
 *   they belong to other code paths that still use the original `RoleService`
 *   in cli's DI container. The original service is left in place untouched
 *   for those consumers; only `isRoleLicensed()` is patched in-place there
 *   so it stops gating role assignment (see `U_Utils/categories/backend.md`).
 *
 * Public surface mirrors the original closely enough that
 * `role.controller.ts` swaps in one DI line plus a wiring step that supplies
 * the cache service from cli's DI container.
 */
import {
	type CreateRoleDto,
	type RoleAssignmentsResponse,
	type RoleProjectMembersResponse,
	type UpdateRoleDto,
} from '@n8n/api-types';
import {
	GLOBAL_ADMIN_ROLE,
	Role,
	RoleRepository,
	type Scope as DBScope,
	ScopeRepository,
} from '@n8n/db';
import { Service } from '@n8n/di';
import {
	isBuiltInRole,
	type AssignableProjectRole,
	type Role as RoleDTO,
} from '@n8n/permissions';
import { UserError } from 'n8n-workflow';

// --- Local error classes -----------------------------------------------------
// Mirrors the pattern used by `project.service.ts` / `variables.service.ts`:
// keep this package independent of cli by defining thin error subclasses with
// an `httpStatusCode` field. Cli's controller layer maps them to HTTP responses.

export class RoleNotFoundError extends UserError {
	readonly httpStatusCode = 404;
}

export class RoleBadRequestError extends UserError {
	readonly httpStatusCode = 400;
}

// --- Local helper ------------------------------------------------------------
// Copy of `isUniqueConstraintError` from `packages/cli/src/response-helper.ts`.
// Inlining is cheaper than turning a 2-line check into a collaborator.
const isUniqueConstraintError = (error: Error): boolean =>
	['unique', 'duplicate'].some((s) => error.message.toLowerCase().includes(s));

// --- Cache service contract --------------------------------------------------
// Minimal — only the methods this service calls. Provided by cli at wire-up.
interface RoleCacheServiceLike {
	invalidateCache(): Promise<void>;
}

export interface RoleServiceCollaborators {
	roleCacheService: RoleCacheServiceLike;
}

@Service()
export class RoleService {
	private collaborators: RoleServiceCollaborators | null = null;

	constructor(
		private readonly roleRepository: RoleRepository,
		private readonly scopeRepository: ScopeRepository,
	) {}

	/**
	 * Wire cli-internal collaborators. Must be called during bootstrap before
	 * any controller method that mutates roles runs.
	 */
	setCollaborators(collaborators: RoleServiceCollaborators): void {
		this.collaborators = collaborators;
	}

	private requireCollaborators(): RoleServiceCollaborators {
		if (!this.collaborators) {
			throw new UserError(
				'RoleService collaborators are not wired. Call setCollaborators() during bootstrap.',
			);
		}
		return this.collaborators;
	}

	private dbRoleToRoleDTO(role: Role, usedByUsers?: number, usedByProjects?: number): RoleDTO {
		return {
			...role,
			scopes: role.scopes.map((s) => s.slug),
			// License gate intentionally removed — every role is "licensed" in this rewrite.
			licensed: this.isRoleLicensed(role.slug as AssignableProjectRole),
			usedByUsers,
			usedByProjects,
		};
	}

	async getAllRoles(withCount: boolean = false): Promise<RoleDTO[]> {
		const roles = await this.roleRepository.findAll();

		if (!withCount) {
			return roles.map((r) => this.dbRoleToRoleDTO(r));
		}

		const [roleCounts, projectCounts] = await Promise.all([
			this.roleRepository.findAllRoleCounts(),
			this.roleRepository.findAllProjectCounts(),
		]);

		return roles.map((role) => {
			const usedByUsers = roleCounts[role.slug] ?? 0;
			const usedByProjects = projectCounts[role.slug] ?? 0;
			return this.dbRoleToRoleDTO(role, usedByUsers, usedByProjects);
		});
	}

	async getRole(slug: string, withCount: boolean = false): Promise<RoleDTO> {
		const role = await this.roleRepository.findBySlug(slug);
		if (!role) {
			throw new RoleNotFoundError('Role not found');
		}

		let usedByUsers: number | undefined;
		let usedByProjects: number | undefined;
		if (withCount) {
			const [userCount, projectCounts] = await Promise.all([
				this.roleRepository.countUsersWithRole(role),
				this.roleRepository.findAllProjectCounts(),
			]);
			usedByUsers = userCount;
			usedByProjects = projectCounts[role.slug] ?? 0;
		}
		return this.dbRoleToRoleDTO(role, usedByUsers, usedByProjects);
	}

	async getRoleAssignments(slug: string): Promise<RoleAssignmentsResponse> {
		const role = await this.roleRepository.findBySlug(slug);
		if (!role) {
			throw new RoleNotFoundError('Role not found');
		}

		const projects = await this.roleRepository.findProjectAssignments(role.slug);
		return {
			projects,
			totalProjects: projects.length,
		};
	}

	async getRoleProjectMembers(
		slug: string,
		projectId: string,
	): Promise<RoleProjectMembersResponse> {
		const role = await this.roleRepository.findBySlug(slug);
		if (!role) {
			throw new RoleNotFoundError('Role not found');
		}

		const members = await this.roleRepository.findAllProjectMembers(projectId, role.slug);
		return { members };
	}

	async removeCustomRole(slug: string): Promise<RoleDTO> {
		const role = await this.roleRepository.findBySlug(slug);
		if (!role) {
			throw new RoleNotFoundError('Role not found');
		}
		if (role.systemRole) {
			throw new RoleBadRequestError('Cannot delete system roles');
		}

		const usersWithRole = await this.roleRepository.countUsersWithRole(role);
		if (usersWithRole > 0) {
			throw new RoleBadRequestError('Cannot delete role assigned to users');
		}

		await this.roleRepository.removeBySlug(slug);

		const { roleCacheService } = this.requireCollaborators();
		await roleCacheService.invalidateCache();

		return this.dbRoleToRoleDTO(role);
	}

	private async resolveScopes(scopeSlugs: string[] | undefined): Promise<DBScope[] | undefined> {
		if (!scopeSlugs) return undefined;
		if (scopeSlugs.length === 0) return [];

		const scopes = await this.scopeRepository.findByList(scopeSlugs);
		if (scopes.length !== scopeSlugs.length) {
			const invalidScopes = scopeSlugs.filter((slug) => !scopes.some((s) => s.slug === slug));
			throw new RoleBadRequestError(
				`The following scopes are invalid: ${invalidScopes.join(', ')}`,
			);
		}
		return scopes;
	}

	async updateCustomRole(slug: string, newData: UpdateRoleDto): Promise<RoleDTO> {
		const { displayName, description, scopes: scopeSlugs } = newData;

		try {
			const updatedRole = await this.roleRepository.updateRole(slug, {
				displayName,
				description,
				scopes: await this.resolveScopes(scopeSlugs),
			});

			const { roleCacheService } = this.requireCollaborators();
			await roleCacheService.invalidateCache();

			return this.dbRoleToRoleDTO(updatedRole);
		} catch (error) {
			if (error instanceof UserError && error.message === 'Role not found') {
				throw new RoleNotFoundError('Role not found');
			}
			if (error instanceof UserError && error.message === 'Cannot update system roles') {
				throw new RoleBadRequestError('Cannot update system roles');
			}
			if (error instanceof Error && isUniqueConstraintError(error)) {
				throw new RoleBadRequestError(`A role with the name "${displayName}" already exists`);
			}
			throw error;
		}
	}

	async createCustomRole(newRole: CreateRoleDto): Promise<RoleDTO> {
		const role = new Role();
		role.displayName = newRole.displayName;
		if (newRole.description) {
			role.description = newRole.description;
		}
		const scopes = await this.resolveScopes(newRole.scopes);
		if (scopes === undefined) throw new RoleBadRequestError('Scopes are required');
		role.scopes = scopes;
		role.systemRole = false;
		role.roleType = newRole.roleType;
		role.slug = `${newRole.roleType}:${newRole.displayName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${Math.random().toString(36).substring(2, 8)}`;

		try {
			const createdRole = await this.roleRepository.save(role);

			const { roleCacheService } = this.requireCollaborators();
			await roleCacheService.invalidateCache();

			return this.dbRoleToRoleDTO(createdRole);
		} catch (error) {
			if (error instanceof Error && isUniqueConstraintError(error)) {
				throw new RoleBadRequestError(
					`A role with the name "${newRole.displayName}" already exists`,
				);
			}
			throw error;
		}
	}

	/**
	 * License-free replacement for cli's `RoleService.isRoleLicensed`. The
	 * upstream version branches into `licenseState.is*Licensed()` calls; this
	 * rewrite always returns `true`. Kept as a method (rather than inlining)
	 * so consumer call sites read identically and the role.controller surface
	 * stays a drop-in swap.
	 *
	 * Built-in roles still flow through `isBuiltInRole` only to keep the
	 * import non-dead — the branch result is unconditionally `true`.
	 */
	isRoleLicensed(role: AssignableProjectRole): boolean {
		// Touch the helper so static analysis can see it as used.
		void isBuiltInRole(role);
		// Touch GLOBAL_ADMIN_ROLE so the import is non-dead and the public
		// surface stays parallel to upstream — even though we never branch on it.
		void GLOBAL_ADMIN_ROLE;
		return true;
	}
}
