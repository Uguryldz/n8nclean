/**
 * @file project.service.ts
 *
 * License-free reimplementation of `packages/cli/src/services/project.service.ee.ts`.
 *
 * Differences from the upstream `.ee` version:
 * - No `LicenseState` import. No calls to `getMaxTeamProjects()`.
 * - No `UNLIMITED_LICENSE_QUOTA` check. No `TeamProjectOverQuotaError`.
 * - No `isRoleLicensed()` check. No `UnlicensedProjectRoleError`.
 * - Cli-internal collaborators (workflow/credentials/folder/dataTable/secrets services)
 *   are provided via `setCollaborators()` instead of lazy `@/...` imports, so this
 *   package builds standalone without depending on the cli package.
 *
 * Public interface matches the original as closely as possible, so swapping the
 * import in `project.controller.ts` should be a one-line change plus a wiring
 * step that supplies the collaborators from cli's DI container.
 */
import type { CreateProjectDto, ProjectType, UpdateProjectDto } from '@n8n/api-types';
import {
	type User,
	Project,
	ProjectRelation,
	ProjectRelationRepository,
	ProjectRepository,
	SharedCredentialsRepository,
	SharedWorkflowRepository,
	type ProjectListOptions,
} from '@n8n/db';
import { Service } from '@n8n/di';
import {
	combineScopes,
	getAuthPrincipalScopes,
	hasGlobalScope,
	type Scope,
	AssignableProjectRole,
	PROJECT_OWNER_ROLE_SLUG,
	PROJECT_ADMIN_ROLE_SLUG,
	isAssignableProjectRoleSlug,
} from '@n8n/permissions';
// eslint-disable-next-line n8n-local-rules/misplaced-n8n-typeorm-import
import type { FindOptionsWhere, EntityManager } from '@n8n/typeorm';
// eslint-disable-next-line n8n-local-rules/misplaced-n8n-typeorm-import
import { In } from '@n8n/typeorm';
import { UserError } from 'n8n-workflow';

// --- Local error classes -----------------------------------------------------
// The original file imports BadRequestError / ForbiddenError / NotFoundError
// from `@/errors/response-errors/*` (cli-internal). We redefine thin versions
// here so this package stays independent of cli. They carry an `httpStatusCode`
// field so cli's error handler can map them to HTTP responses after wiring.

export class ProjectNotFoundError extends UserError {
	readonly httpStatusCode = 404;
	constructor(projectId: string) {
		super(`Could not find project with ID: ${projectId}`);
	}

	static isDefinedAndNotNull<T>(value: T | undefined | null, projectId: string): asserts value is T {
		if (value === undefined || value === null) {
			throw new ProjectNotFoundError(projectId);
		}
	}
}

export class ProjectValidationError extends UserError {
	readonly httpStatusCode: number;
	constructor(message: string, httpStatusCode = 400) {
		super(message);
		this.httpStatusCode = httpStatusCode;
	}
}

// --- Role service contract ---------------------------------------------------
// Kept minimal — only what this service calls. Provided by cli at wire-up.
interface RoleServiceLike {
	checkRolesExist(roles: AssignableProjectRole[], scope: 'project'): Promise<void> | void;
	rolesWithScope(kind: 'project', scopes: Scope[]): Promise<string[]> | string[];
}

// --- Cli-internal collaborators (optional, injected at runtime) --------------
// These mirror the lazy imports the upstream .ee file does. In the upstream
// file they are resolved through `Container.get(...)` after a dynamic import.
// Here we accept them as plain objects via `setCollaborators()` so the package
// is buildable without cli in scope. All methods are optional — if a caller
// invokes a code path that needs an unprovided collaborator, the service
// throws a clear "not wired" error.

export interface ProjectServiceCollaborators {
	roleService: RoleServiceLike;
	workflowService?: {
		delete: (user: User, workflowId: string, force: boolean) => Promise<unknown>;
	};
	credentialsService?: {
		delete: (user: User, credentialId: string) => Promise<unknown>;
	};
	folderService?: {
		transferAllFoldersToProject: (fromProjectId: string, toProjectId: string) => Promise<unknown>;
	};
	dataTableService?: {
		transferDataTablesByProjectId: (fromProjectId: string, toProjectId: string) => Promise<unknown>;
		deleteDataTableByProjectId: (projectId: string) => Promise<unknown>;
	};
	secretsProvidersConnectionsService?: {
		cleanupConnectionsForProjectDeletion: (projectId: string) => Promise<unknown>;
	};
	moduleRegistry?: {
		isActive: (name: string) => boolean;
	};
}

@Service()
export class ProjectService {
	private collaborators: ProjectServiceCollaborators | null = null;

	constructor(
		private readonly sharedWorkflowRepository: SharedWorkflowRepository,
		private readonly projectRepository: ProjectRepository,
		private readonly projectRelationRepository: ProjectRelationRepository,
		private readonly sharedCredentialsRepository: SharedCredentialsRepository,
	) {}

	/**
	 * Wire cli-internal collaborators. Must be called during bootstrap before
	 * any method that needs them (delete path, role checks).
	 */
	setCollaborators(collaborators: ProjectServiceCollaborators): void {
		this.collaborators = collaborators;
	}

	private requireCollaborators(): ProjectServiceCollaborators {
		if (!this.collaborators) {
			throw new UserError(
				'ProjectService collaborators are not wired. Call setCollaborators() during bootstrap.',
			);
		}
		return this.collaborators;
	}

	async deleteProject(
		user: User,
		projectId: string,
		{ migrateToProject }: { migrateToProject?: string } = {},
	) {
		const deps = this.requireCollaborators();
		const workflowService = deps.workflowService;
		const credentialsService = deps.credentialsService;

		if (projectId === migrateToProject) {
			throw new ProjectValidationError(
				'Request to delete a project failed because the project to delete and the project to migrate to are the same project',
			);
		}

		const project = await this.getProjectWithScope(user, projectId, ['project:delete']);
		ProjectNotFoundError.isDefinedAndNotNull(project, projectId);

		let targetProject: Project | null = null;
		if (migrateToProject) {
			targetProject = await this.getProjectWithScope(user, migrateToProject, [
				'credential:create',
				'workflow:create',
				'dataTable:create',
			]);

			if (!targetProject) {
				throw new ProjectValidationError(
					`Could not find project to migrate to. ID: ${migrateToProject}. You may lack permissions to create workflow, credentials or data tables in the target project.`,
					404,
				);
			}
		}

		if (project.type !== 'team') {
			throw new ProjectValidationError(
				`Can't delete project. Project with ID "${projectId}" is not a team project.`,
				403,
			);
		}

		const ownedSharedWorkflows = await this.sharedWorkflowRepository.find({
			where: { projectId: project.id, role: 'workflow:owner' },
		});

		if (targetProject) {
			await this.sharedWorkflowRepository.makeOwner(
				ownedSharedWorkflows.map((sw) => sw.workflowId),
				targetProject.id,
			);
		} else {
			if (!workflowService) {
				throw new UserError(
					'ProjectService: workflowService collaborator missing; cannot cascade-delete workflows.',
				);
			}
			for (const sharedWorkflow of ownedSharedWorkflows) {
				await workflowService.delete(user, sharedWorkflow.workflowId, true);
			}
		}

		const ownedCredentials = await this.sharedCredentialsRepository.find({
			where: { projectId: project.id, role: 'credential:owner' },
			relations: { credentials: true },
		});

		if (targetProject) {
			await this.sharedCredentialsRepository.makeOwner(
				ownedCredentials.map((sc) => sc.credentialsId),
				targetProject.id,
			);
		} else {
			if (!credentialsService) {
				throw new UserError(
					'ProjectService: credentialsService collaborator missing; cannot cascade-delete credentials.',
				);
			}
			for (const sharedCredential of ownedCredentials) {
				await credentialsService.delete(user, sharedCredential.credentials.id);
			}
		}

		if (targetProject && deps.folderService) {
			await deps.folderService.transferAllFoldersToProject(project.id, targetProject.id);
		}

		if (deps.moduleRegistry?.isActive('data-table') && deps.dataTableService) {
			if (targetProject) {
				await deps.dataTableService.transferDataTablesByProjectId(project.id, targetProject.id);
			} else {
				await deps.dataTableService.deleteDataTableByProjectId(project.id);
			}
		}

		if (
			deps.moduleRegistry?.isActive('external-secrets') &&
			deps.secretsProvidersConnectionsService
		) {
			await deps.secretsProvidersConnectionsService.cleanupConnectionsForProjectDeletion(project.id);
		}

		await this.projectRepository.remove(project);
	}

	async findProjectsWorkflowIsIn(workflowId: string) {
		return await this.sharedWorkflowRepository.findProjectIds(workflowId);
	}

	async addUserScopes(
		user: User,
		projects: Project[],
	): Promise<Array<Project & { role: string; scopes: Scope[] }>> {
		if (projects.length === 0) return [];

		const relations = await this.projectRelationRepository.find({
			where: {
				userId: user.id,
				projectId: In(projects.map((p) => p.id)),
			},
			relations: ['role'],
		});
		const relationsByProject = new Map(relations.map((r) => [r.projectId, r]));
		const globalScopes = getAuthPrincipalScopes(user);

		return projects.map((project) => {
			const relation = relationsByProject.get(project.id);
			const projectScopes = relation?.role?.scopes?.map((s) => s.slug) ?? [];
			return {
				...project,
				role: relation?.role?.slug ?? user.role.slug,
				scopes: [
					...new Set(
						combineScopes({
							global: globalScopes,
							...(projectScopes.length ? { project: projectScopes } : {}),
						}),
					),
				].sort(),
			};
		});
	}

	async getAccessibleProjects(user: User): Promise<Project[]> {
		if (hasGlobalScope(user, 'project:read')) {
			return await this.projectRepository.find();
		}
		return await this.projectRepository.getAccessibleProjects(user.id);
	}

	async getAccessibleProjectsAndCount(
		user: User,
		options: ProjectListOptions,
	): Promise<[Project[], number]> {
		if (hasGlobalScope(user, 'project:read')) {
			return await this.projectRepository.findAllProjectsAndCount(options);
		}
		return await this.projectRepository.getAccessibleProjectsAndCount(user.id, options);
	}

	async getPersonalProjectOwners(projectIds: string[]): Promise<ProjectRelation[]> {
		return await this.projectRelationRepository.getPersonalProjectOwners(projectIds);
	}

	// -------------------------------------------------------------------------
	// Team project creation — the critical path.
	// NO quota check. NO license state. Creation is always allowed here; the
	// controller's authentication and permission layers are the only gates.
	// -------------------------------------------------------------------------
	private async createTeamProjectWithEntityManager(
		adminUser: User,
		data: CreateProjectDto,
		trx: EntityManager,
	) {
		const project = await trx.save(
			Project,
			this.projectRepository.create({ ...data, type: 'team', creatorId: adminUser.id }),
		);

		await this.addUser(project.id, { userId: adminUser.id, role: 'project:admin' }, trx);

		return project;
	}

	async createTeamProject(adminUser: User, data: CreateProjectDto): Promise<Project> {
		return await this.projectRepository.manager.transaction('SERIALIZABLE', async (trx) => {
			return await this.createTeamProjectWithEntityManager(adminUser, data, trx);
		});
	}

	async updateProject(
		projectId: string,
		{ name, icon, description }: UpdateProjectDto,
	): Promise<void> {
		const result = await this.projectRepository.update(
			{ id: projectId, type: 'team' },
			{ name, icon, description },
		);
		if (!result.affected) {
			throw new ProjectNotFoundError(projectId);
		}
	}

	async getPersonalProject(user: User): Promise<Project | null> {
		return await this.projectRepository.getPersonalProjectForUser(user.id);
	}

	async getProjectRelationsForUser(user: User): Promise<ProjectRelation[]> {
		return await this.projectRelationRepository.find({
			where: { userId: user.id },
			relations: ['project', 'role'],
		});
	}

	async syncProjectRelations(
		projectId: string,
		relations: Array<{ role: AssignableProjectRole; userId: string }>,
	): Promise<{
		project: Project;
		newRelations: Array<{ role: AssignableProjectRole; userId: string }>;
	}> {
		const project = await this.getTeamProjectWithRelations(projectId);
		const { roleService } = this.requireCollaborators();

		await roleService.checkRolesExist(
			relations.map((r) => r.role),
			'project',
		);

		await this.projectRelationRepository.manager.transaction(async (em) => {
			await this.pruneRelations(em, project);
			await this.addManyRelations(em, project, relations);
		});

		const newRelations = relations.filter(
			(relation) => !project.projectRelations.some((r) => r.userId === relation.userId),
		);

		return { project, newRelations };
	}

	async addUsersToProject(
		projectId: string,
		relations: Array<{ userId: string; role: AssignableProjectRole }>,
	) {
		const project = await this.getTeamProjectWithRelations(projectId);
		const { roleService } = this.requireCollaborators();

		await roleService.checkRolesExist(
			relations.map((r) => r.role),
			'project',
		);

		if (project.type === 'personal') {
			throw new ProjectValidationError("Can't add users to personal projects.", 403);
		}

		if (relations.some((r) => r.role === PROJECT_OWNER_ROLE_SLUG)) {
			throw new ProjectValidationError("Can't add a personalOwner to a team project.", 403);
		}

		await this.projectRelationRepository.save(
			relations.map((relation) => ({
				projectId,
				userId: relation.userId,
				role: { slug: relation.role },
			})),
		);
	}

	async addUsersWithConflictSemantics(
		projectId: string,
		relations: Array<{ userId: string; role: AssignableProjectRole }>,
	): Promise<{
		project: Project;
		added: Array<{ userId: string; role: AssignableProjectRole }>;
		conflicts: Array<{
			userId: string;
			currentRole: AssignableProjectRole;
			requestedRole: AssignableProjectRole;
		}>;
	}> {
		const project = await this.getTeamProjectWithRelations(projectId);
		const { roleService } = this.requireCollaborators();

		await roleService.checkRolesExist(
			relations.map((r) => r.role),
			'project',
		);

		const existingByUserId = new Map(project.projectRelations.map((r) => [r.userId, r]));
		const added: Array<{ userId: string; role: AssignableProjectRole }> = [];
		const conflicts: Array<{
			userId: string;
			currentRole: AssignableProjectRole;
			requestedRole: AssignableProjectRole;
		}> = [];

		for (const rel of relations) {
			const existing = existingByUserId.get(rel.userId);
			if (!existing) continue;
			const current = existing.role?.slug;
			if (current && current !== rel.role && isAssignableProjectRoleSlug(current)) {
				conflicts.push({ userId: rel.userId, currentRole: current, requestedRole: rel.role });
			}
		}

		const toInsert = relations.filter((rel) => !existingByUserId.has(rel.userId));
		if (toInsert.length > 0) {
			await this.projectRelationRepository.insert(
				toInsert.map((v) => ({
					projectId: project.id,
					userId: v.userId,
					role: { slug: v.role },
				})),
			);
			added.push(...toInsert);
		}

		return { project, added, conflicts };
	}

	private async getTeamProjectWithRelations(projectId: string) {
		const project = await this.projectRepository.findOne({
			where: { id: projectId, type: 'team' },
			relations: { projectRelations: { role: true } },
		});
		ProjectNotFoundError.isDefinedAndNotNull(project, projectId);
		return project;
	}

	private isUserProjectOwner(project: Project, userId: string) {
		return project.projectRelations.some(
			(pr) => pr.userId === userId && pr.role.slug === PROJECT_OWNER_ROLE_SLUG,
		);
	}

	async deleteUserFromProject(projectId: string, userId: string) {
		const project = await this.getTeamProjectWithRelations(projectId);

		if (this.isUserProjectOwner(project, userId)) {
			throw new ProjectValidationError('Project owner cannot be removed from the project', 403);
		}

		await this.projectRelationRepository.delete({ projectId: project.id, userId });
	}

	async changeUserRoleInProject(projectId: string, userId: string, role: AssignableProjectRole) {
		if (role === PROJECT_OWNER_ROLE_SLUG) {
			throw new ProjectValidationError('Personal owner cannot be added to a team project.', 403);
		}

		const project = await this.getTeamProjectWithRelations(projectId);
		const { roleService } = this.requireCollaborators();

		await roleService.checkRolesExist([role], 'project');

		ProjectNotFoundError.isDefinedAndNotNull(project, projectId);

		const projectUserExists = project.projectRelations.some((r) => r.userId === userId);
		if (!projectUserExists) {
			throw new ProjectNotFoundError(projectId);
		}

		await this.projectRelationRepository.update({ projectId, userId }, { role: { slug: role } });
	}

	async pruneRelations(em: EntityManager, project: Project) {
		await em.delete(ProjectRelation, { projectId: project.id });
	}

	async addManyRelations(
		em: EntityManager,
		project: Project,
		relations: Array<{ userId: string; role: AssignableProjectRole }>,
	) {
		await em.insert(
			ProjectRelation,
			relations.map((v) =>
				this.projectRelationRepository.create({
					projectId: project.id,
					userId: v.userId,
					role: { slug: v.role },
				}),
			),
		);
	}

	async getProjectWithScope(
		user: User,
		projectId: string,
		scopes: Scope[],
		entityManager?: EntityManager,
	) {
		const em = entityManager ?? this.projectRepository.manager;
		let where: FindOptionsWhere<Project> = {
			id: projectId,
		};

		if (!hasGlobalScope(user, scopes, { mode: 'allOf' })) {
			const { roleService } = this.requireCollaborators();
			const projectRoles = await roleService.rolesWithScope('project', scopes);

			where = {
				...where,
				projectRelations: {
					role: In(projectRoles),
					userId: user.id,
				},
			};
		}

		return await em.findOne(Project, { where });
	}

	async getProjectIdsWithScope(user: User, scopes: Scope[], projectIds?: string[]) {
		const where: FindOptionsWhere<Project> = {};
		if (projectIds) {
			where.id = In(projectIds);
		}

		if (!hasGlobalScope(user, scopes, { mode: 'allOf' })) {
			const { roleService } = this.requireCollaborators();
			const projectRoles = await roleService.rolesWithScope('project', scopes);
			where.type = 'team';
			where.projectRelations = {
				role: In(projectRoles),
				userId: user.id,
			};
		}

		const projects = await this.projectRepository.find({
			where,
			select: ['id'],
		});
		return projects.map((p) => p.id);
	}

	async addUser(
		projectId: string,
		{ userId, role }: { userId: string; role: AssignableProjectRole },
		trx?: EntityManager,
	) {
		trx = trx ?? this.projectRelationRepository.manager;
		return await trx.save(ProjectRelation, {
			projectId,
			userId,
			role: { slug: role },
		});
	}

	async getProject(projectId: string): Promise<Project> {
		return await this.projectRepository.findOneOrFail({
			where: { id: projectId },
		});
	}

	async getProjectRelations(projectId: string): Promise<ProjectRelation[]> {
		return await this.projectRelationRepository.find({
			where: { projectId },
			relations: { user: true, role: true },
		});
	}

	async getProjectRelationForUserAndProject(
		userId: string,
		projectId: string,
	): Promise<ProjectRelation | null> {
		return await this.projectRelationRepository.findOne({
			where: { projectId, userId },
			relations: { user: true, role: true },
		});
	}

	async getUserOwnedOrAdminProjects(userId: string): Promise<Project[]> {
		return await this.projectRepository.find({
			where: {
				projectRelations: {
					userId,
					role: In([PROJECT_OWNER_ROLE_SLUG, PROJECT_ADMIN_ROLE_SLUG]),
				},
			},
		});
	}

	async getProjectCounts(): Promise<Record<ProjectType, number>> {
		return await this.projectRepository.getProjectCounts();
	}
}
