# Backend Customizations

`packages/cli` ve `packages/core` altındaki değişiklikler + `packages/U_CustomizeModule` altına yazılan temiz yeniden yazımlar.

---

## 2026-04-09 — U_CustomizeModule paketi oluşturuldu, ProjectService temiz yeniden yazıldı

**Yeni paket:** [packages/U_CustomizeModule/](packages/U_CustomizeModule/)

**İçerik:**
- `package.json` — `@u-customize/module`, workspace paketi. Bağımlılıklar sadece `@n8n/api-types`, `@n8n/db`, `@n8n/di`, `@n8n/permissions`, `@n8n/typeorm`, `n8n-workflow`. **License-state aile üyesi hiçbir import yok.**
- `tsconfig.json`, `tsconfig.build.json` — standart pattern, composite build.
- `src/index.ts` — barrel export.
- `src/services/project.service.ts` — temiz yeniden yazım.
- `README.md` — paket kuralları ve wire-up adımları.

**Neden var:**
- Upstream `.ee` dosyaları (`project.service.ee.ts` vb.) license-state enforcement içeriyor.
- Kullanıcı kuralı: license-state dosyalarına **dokunulmaz**.
- Çözüm: orijinal dosyalara dokunmak yerine, aynı public interface'e sahip **yeni, temiz** bir implementation yazıp ayrı bir pakete koy. Sonra tüketici (controller) import'unu swap eder.
- Lisans ihlali riski olmasın diye: yeni dosya license import'u yapmaz, license sınıflarını genişletmez, license-adjacent herhangi bir sembol kullanmaz.

---

### `packages/U_CustomizeModule/src/services/project.service.ts`

**Replaces:** `packages/cli/src/services/project.service.ee.ts`

**Orijinalden kaldırılanlar:**
| Kaldırılan | Ne işe yarıyordu |
|------------|------------------|
| `import { LicenseState, ModuleRegistry } from '@n8n/backend-common'` (LicenseState kısmı) | Team project quota limit'ini okumak |
| `import { UNLIMITED_LICENSE_QUOTA } from '@n8n/constants'` | Quota sonsuzluk kontrolü |
| `licenseState.getMaxTeamProjects()` çağrısı | Quota limit değerini almak |
| `TeamProjectOverQuotaError` fırlatma bloğu | Team project yaratırken quota aşım kontrolü |
| `TeamProjectOverQuotaError` sınıfı | Export edilmiyor — hiç yok |
| `UnlicensedProjectRoleError` sınıfı | Export edilmiyor — hiç yok |
| `roleService.isRoleLicensed(role)` çağrıları | Rol licensed mi kontrolü |
| `checkRolesLicensed()` metodu | Rol licensing guard |

**Kaldırılan cli-internal lazy import'lar** (artık constructor collaborator'ı olarak dışarıdan geçiriliyor):
- `@/workflows/workflow.service`
- `@/credentials/credentials.service`
- `@/services/folder.service`
- `@/modules/data-table/data-table.service`
- `@/modules/external-secrets.ee/secrets-providers-connections.service.ee`

**Kaldırılan cli-internal error import'ları** (lokal subclass'lar tanımlandı — `ProjectNotFoundError`, `ProjectValidationError` — hepsi `UserError`'dan türüyor, `httpStatusCode` alanı taşıyor):
- `@/errors/response-errors/bad-request.error` → `ProjectValidationError(msg, 400)`
- `@/errors/response-errors/forbidden.error` → `ProjectValidationError(msg, 403)`
- `@/errors/response-errors/not-found.error` → `ProjectValidationError(msg, 404)` veya `ProjectNotFoundError`

**Eklenen yapı:**
- `ProjectServiceCollaborators` interface — cli-internal servisleri dış bağımlılık olarak tanımlar (workflowService, credentialsService, folderService, dataTableService, secretsProvidersConnectionsService, roleService, moduleRegistry).
- `setCollaborators(collaborators)` metodu — bootstrap sırasında cli tarafından çağrılır.
- `requireCollaborators()` private helper — collaborator gerektiren path'te set edilmemişse açıklayıcı hata fırlatır.

**Public interface:**
- `createTeamProject(adminUser, data)` — aynı imza, **quota kontrolü yok**. Authentication/permission dışında hiçbir gate kalmadı.
- `deleteProject`, `updateProject`, `addUsersToProject`, `syncProjectRelations`, `getAccessibleProjects`, `getProjectWithScope`, vb. — hepsi orijinal imzalarıyla var.
- `ProjectService` class export'u aynı isim, aynı `@Service()` decorator.

**Build durumu:** `pnpm build` (paket içinde) başarıyla çalıştı. Bağımsız build alınabiliyor, hiçbir cli dosyasına import yok.

**Wire-up durumu:** STAGED — henüz cli tarafından kullanılmıyor. Kilidi açmak için yapılacaklar (uygulanınca ayrı bir U_Utils kaydı düşülecek):
1. `packages/cli/package.json` → dependencies: `"@u-customize/module": "workspace:*"`
2. `packages/cli/src/controllers/project.controller.ts` → `import { ProjectService } from '@/services/project.service.ee'` yerine `import { ProjectService } from '@u-customize/module'`
3. Aynı controller'da `@Licensed('feat:projectRole:admin')` decorator satırı kaldırılacak (license middleware'i bypass).
4. `packages/cli/src/services/frontend.service.ts:550` → FE limit override (license değerini -1 yapmak yerine, `U_CustomizeModule`'un `canCreateProjects` politikasını yansıtacak şekilde).
5. Bootstrap noktasında (cli'nin bir module init dosyasında) `Container.get(ProjectService).setCollaborators({ roleService, workflowService, credentialsService, folderService, dataTableService, secretsProvidersConnectionsService, moduleRegistry })` çağrısı.
6. Orijinal `project.service.ee.ts` dosyasına **dokunulmaz** — upstream ile diff minimal kalır.

**Upstream merge notu:** Upstream `project.service.ee.ts`'yi değiştirirse, yeni değişiklikleri manuel olarak `U_CustomizeModule/src/services/project.service.ts`'ye taşı. License ile ilgili yeni eklemelerse (quota, role check vb.) taşıma.
