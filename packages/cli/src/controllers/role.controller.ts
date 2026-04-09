// [U_Utils customize] License-free Project Roles surface.
//
// What changed vs. upstream:
// - The 3 `@Licensed(LICENSE_FEATURES.CUSTOM_ROLES)` decorators (POST, PATCH,
//   DELETE) are removed. They were the only path-level license gate.
// - Service is wired through `@u-customize/module`'s `RoleService` rewrite,
//   which has no `LicenseState` import and whose `isRoleLicensed()` always
//   returns `true`. The customize service receives its `RoleCacheService`
//   collaborator from cli's DI container in the constructor below.
// - Local domain errors from the customize package (`RoleNotFoundError`,
//   `RoleBadRequestError`) are caught here and re-thrown as cli HTTP errors
//   so the framework returns the right status code.
// - The original cli `RoleService` is intentionally still wired into DI for
//   other consumers (project.service.ee.ts uses it for role licensing checks
//   on member assignment); a separate one-line in-place patch on
//   `role.service.ts:isRoleLicensed` makes those callers also bypass the
//   license check without modifying any `.ee` file.
//
// See U_Utils/categories/backend.md.
import {
	CreateRoleDto,
	RoleAssignmentsResponseDto,
	RoleGetQueryDto,
	RoleListQueryDto,
	RoleProjectMembersResponseDto,
	UpdateRoleDto,
} from '@n8n/api-types';
import type { RoleAssignmentsResponse, RoleProjectMembersResponse } from '@n8n/api-types';
import { AuthenticatedRequest } from '@n8n/db';
import {
	Body,
	Delete,
	Get,
	GlobalScope,
	Param,
	Patch,
	Post,
	Query,
	RestController,
} from '@n8n/decorators';
import { Role as RoleDTO } from '@n8n/permissions';
import {
	RoleService as CustomizeRoleService,
	RoleBadRequestError,
	RoleNotFoundError as CustomizeRoleNotFoundError,
} from '@u-customize/module';

import { BadRequestError } from '@/errors/response-errors/bad-request.error';
import { NotFoundError } from '@/errors/response-errors/not-found.error';
import { RoleCacheService } from '@/services/role-cache.service';

@RestController('/roles')
export class RoleController {
	constructor(
		private readonly roleService: CustomizeRoleService,
		roleCacheService: RoleCacheService,
	) {
		// One-time wiring of cli-internal collaborators on the customize service.
		// Safe to call repeatedly — DI gives us a singleton instance.
		this.roleService.setCollaborators({ roleCacheService });
	}

	@Get('/')
	async getAllRoles(
		_req: AuthenticatedRequest,
		_res: Response,
		@Query query: RoleListQueryDto,
	): Promise<Record<string, RoleDTO[]>> {
		const allRoles = await this.roleService.getAllRoles(query.withUsageCount);
		return {
			global: allRoles.filter((r) => r.roleType === 'global'),
			project: allRoles.filter((r) => r.roleType === 'project'),
			credential: allRoles.filter((r) => r.roleType === 'credential'),
			workflow: allRoles.filter((r) => r.roleType === 'workflow'),
		};
	}

	@Get('/:slug/assignments/:projectId/members')
	@GlobalScope('role:manage')
	async getRoleProjectMembers(
		_req: AuthenticatedRequest,
		_res: Response,
		@Param('slug') slug: string,
		@Param('projectId') projectId: string,
	): Promise<RoleProjectMembersResponse> {
		try {
			const result = await this.roleService.getRoleProjectMembers(slug, projectId);
			return RoleProjectMembersResponseDto.parse(result);
		} catch (error) {
			throw mapCustomizeError(error);
		}
	}

	@Get('/:slug/assignments')
	@GlobalScope('role:manage')
	async getRoleAssignments(
		_req: AuthenticatedRequest,
		_res: Response,
		@Param('slug') slug: string,
	): Promise<RoleAssignmentsResponse> {
		try {
			const result = await this.roleService.getRoleAssignments(slug);
			return RoleAssignmentsResponseDto.parse(result);
		} catch (error) {
			throw mapCustomizeError(error);
		}
	}

	@Get('/:slug')
	async getRoleBySlug(
		_req: AuthenticatedRequest,
		_res: Response,
		@Param('slug') slug: string,
		@Query query: RoleGetQueryDto,
	): Promise<RoleDTO> {
		try {
			return await this.roleService.getRole(slug, query.withUsageCount);
		} catch (error) {
			throw mapCustomizeError(error);
		}
	}

	@Patch('/:slug')
	@GlobalScope('role:manage')
	async updateRole(
		_req: AuthenticatedRequest,
		_res: Response,
		@Param('slug') slug: string,
		@Body updateRole: UpdateRoleDto,
	): Promise<RoleDTO> {
		try {
			return await this.roleService.updateCustomRole(slug, updateRole);
		} catch (error) {
			throw mapCustomizeError(error);
		}
	}

	@Delete('/:slug')
	@GlobalScope('role:manage')
	async deleteRole(
		_req: AuthenticatedRequest,
		_res: Response,
		@Param('slug') slug: string,
	): Promise<RoleDTO> {
		try {
			return await this.roleService.removeCustomRole(slug);
		} catch (error) {
			throw mapCustomizeError(error);
		}
	}

	@Post('/')
	@GlobalScope('role:manage')
	async createRole(
		_req: AuthenticatedRequest,
		_res: Response,
		@Body createRole: CreateRoleDto,
	): Promise<RoleDTO> {
		try {
			return await this.roleService.createCustomRole(createRole);
		} catch (error) {
			throw mapCustomizeError(error);
		}
	}
}

/**
 * Map customize-module domain errors to cli's HTTP response error classes
 * so the framework returns the correct status code and JSON body.
 */
function mapCustomizeError(error: unknown): unknown {
	if (error instanceof CustomizeRoleNotFoundError) {
		return new NotFoundError(error.message);
	}
	if (error instanceof RoleBadRequestError) {
		return new BadRequestError(error.message);
	}
	return error;
}
