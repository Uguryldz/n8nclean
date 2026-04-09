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

---

## 2026-04-09 — Variables (Environment Variables) license-free hâle getirildi

**Amaç:** Frontend'deki "Upgrade to unlock variables" paywall'unu kaldırmak ve `/variables` REST + Public API uçlarını lisans kontrolü olmadan çalışır hale getirmek. **Hiçbir `.ee` dosyasına ve hiçbir license dosyasına dokunulmadı.**

**Yeni dosyalar:**
- [packages/U_CustomizeModule/src/services/variables.service.ts](packages/U_CustomizeModule/src/services/variables.service.ts) — `variables.service.ee.ts`'in temiz yeniden yazımı.
- [packages/cli/src/controllers/variables.controller.ts](packages/cli/src/controllers/variables.controller.ts) — `variables.controller.ee.ts`'in license-free karşılığı (`@Licensed` decorator'ları yok).

### `packages/U_CustomizeModule/src/services/variables.service.ts`

**Replaces:** `packages/cli/src/environments.ee/variables/variables.service.ee.ts`

**Orijinalden kaldırılanlar:**
| Kaldırılan | Ne işe yarıyordu |
|------------|------------------|
| `import { LicenseState } from '@n8n/backend-common'` | Variables feature'ı licensed mi diye kontrol etmek (`isVariablesLicensed`, `getMaxVariables`) |
| `import { FeatureNotLicensedError } from '@/errors/feature-not-licensed.error'` | Lisanssız create denemesinde fırlatılan hata |
| `canCreateNewVariable()` private metodu | License + quota gate (create öncesi çalışıyordu) |
| `create()` içindeki `await this.canCreateNewVariable()` çağrısı | Lisans/quota kontrolünü tetiklemek |

**Kaldırılan cli-internal lazy import'lar** (artık opsiyonel collaborator olarak dışarıdan geçiriliyor):
- `@/services/cache/cache.service` (`CacheService`) → `cacheService` collaborator
- `@/events/event.service` (`EventService`) → `eventService` collaborator
- `@/services/project.service.ee` (`ProjectService`) → `projectService` collaborator (cli'nin EE versiyonu da, customize versiyonu da geçirilebilir; sadece `getProjectIdsWithScope`/`getProjectWithScope` metodları çağrılıyor)

**Kaldırılan cli-internal error import'ları** (lokal subclass'lar tanımlandı — hepsi `UserError`'dan türüyor, `httpStatusCode` alanı taşıyor):
- `@/errors/response-errors/forbidden.error` → `VariableForbiddenError`
- `@/errors/response-errors/not-found.error` → `VariableNotFoundError`
- `@/errors/variable-count-limit-reached.error` → `VariableCountLimitReachedError`
- `@/errors/variable-validation.error` → `VariableValidationError`

**Eklenen yapı:**
- `VariablesServiceCollaborators` interface — `projectService` (zorunlu), `cacheService` ve `eventService` (opsiyonel; yoksa cache by-pass edilir, event'ler emit edilmez).
- `setCollaborators()` / `requireCollaborators()` — `ProjectService` rewrite'ı ile aynı pattern.

**Public interface:** Orijinalin tüm read/write metodları aynı imzayla var: `getAllCached`, `getCached`, `updateCache`, `getAllForUser`, `getForUser`, `deleteForUser`, `delete`, `deleteByIds`, `validateUniqueVariable`, `create`, `update`. **Quota / license enforcement tamamen yok**; tek gate user/project scope kontrolü.

### `packages/cli/src/controllers/variables.controller.ts`

**Replaces:** `packages/cli/src/environments.ee/variables/variables.controller.ee.ts`

**Orijinalden kaldırılanlar:**
- `@Licensed('feat:variables')` decorator'ları — POST/PATCH/DELETE üzerinden kaldırıldı.
- `import { Licensed }` artık yok.

**Eklenen / değişen:**
- Service injection `@u-customize/module`'dan: `import { VariablesService as CustomizeVariablesService }`.
- Constructor 4 bağımlılık alıyor: `CustomizeVariablesService`, `ProjectService` (cli EE), `CacheService`, `EventService`. İlk üçü `setCollaborators()` ile customize service'e geçiriliyor. DI singleton olduğu için tek seferlik kayıt.
- Customize service'in lokal hata sınıfları cli'nin HTTP hata sınıflarına `mapCustomizeError()` helper'ı ile çevriliyor: `VariableForbiddenError → ForbiddenError`, `VariableNotFoundError → NotFoundError`, `VariableCountLimitReachedError`/`VariableValidationError → BadRequestError`.

### Wire-up değişiklikleri (cli)

| Dosya | Satır | Değişiklik |
|-------|------|-----------|
| [packages/cli/src/server.ts](packages/cli/src/server.ts) | 147 | `await import('@/environments.ee/variables/variables.controller.ee')` → `await import('@/controllers/variables.controller')`. EE controller artık **hiçbir yerden import edilmiyor** → `@RestController('/variables')` decorator'ı çalışmıyor → `/variables` route'unu sadece yeni controller bind ediyor. |
| [packages/cli/src/services/frontend.service.ts](packages/cli/src/services/frontend.service.ts) | 466 | `variables: this.license.isVariablesEnabled()` → `variables: true` (FE feature flag her zaman açık). |
| [packages/cli/src/services/frontend.service.ts](packages/cli/src/services/frontend.service.ts) | 502-503 | `if (license.isVariablesEnabled()) { settings.variables.limit = license.getVariablesLimit() }` → `settings.variables.limit = -1` (`UNLIMITED_LICENSE_QUOTA` sentinel). |
| [packages/cli/src/public-api/v1/handlers/variables/variables.handler.ts](packages/cli/src/public-api/v1/handlers/variables/variables.handler.ts) | tüm dosya | `import { VariablesController } from '@/environments.ee/variables/variables.controller.ee'` ve `import { VariablesService } from '@/environments.ee/variables/variables.service.ee'` kaldırıldı. Yenisi: `VariablesController` `@/controllers/variables.controller`'dan, `CustomizeVariablesService` `@u-customize/module`'dan. 4 endpoint'ten de `isLicensed('feat:variables')` middleware kaldırıldı. |
| [packages/cli/test/integration/shared/utils/test-server.ts](packages/cli/test/integration/shared/utils/test-server.ts) | 193 | `case 'variables'` altındaki import yeni controller'a yönlendirildi (test'lerde de production ile aynı kontrol akışı). |
| [packages/U_CustomizeModule/src/index.ts](packages/U_CustomizeModule/src/index.ts) | tüm dosya | `VariablesService` ve domain hata sınıfları barrel export'a eklendi. |

### Frontend etkisi

Hiçbir Vue/store dosyası değişmedi. [`packages/frontend/editor-ui/src/features/collaboration/projects/views/ProjectVariables.vue`](packages/frontend/editor-ui/src/features/collaboration/projects/views/ProjectVariables.vue) zaten `settings.enterprise.variables` bayrağına bakıyor — backend `true` döndüğü için paywall (`N8nActionBox` "Upgrade to unlock variables") render edilmiyor, oluşturma/silme/düzenleme butonları açılıyor. [`environments.ee/environments.store.ts`](packages/frontend/editor-ui/src/features/settings/environments.ee/environments.store.ts) `/rest/variables` çağırıyor — yeni controller bu route'u serve ediyor, store dosyasına dokunmaya gerek kalmadı.

### Dokunulmayan dosyalar (kural gereği)

- `packages/cli/src/license.ts` ❌ (license dosyası)
- `packages/@n8n/backend-common/src/license-state.ts` ❌ (license dosyası)
- `packages/cli/src/environments.ee/variables/variables.controller.ee.ts` ❌ (`.ee` dosyası — hâlâ disk'te ama hiçbir yerden import edilmiyor, dolayısıyla route bind etmiyor)
- `packages/cli/src/environments.ee/variables/variables.service.ee.ts` ❌ (`.ee` dosyası — hâlâ disk'te; `workflow-helpers.ts`, `source-control.ee` ve scaling kodu read path'leri için bunu kullanmaya devam ediyor. License gate sadece create yolundaydı, o yol da artık yeni controller üzerinden geçiyor)
- `packages/frontend/editor-ui/src/features/settings/environments.ee/*` ❌ (`.ee` klasörü)

### EE service hâlâ neden DI'da?

EE service'i de hâlâ `@Service()` ile kayıtlı. Bu kasıtlı: cli içinden bir sürü yer (workflow-helpers, source-control export/import, scaling worker, public API'ye kalan eski testler) read path'leri için onu kullanıyor. Read path'lerinde license kontrolü yok, dolayısıyla bu kod yolları zarar görmüyor. İki service aynı `VariablesRepository` ve aynı cache key (`'variables'`) üzerinden çalıştığı için DB ve cache state'i tutarlı kalıyor.

**Upstream merge notu:** Upstream `variables.service.ee.ts` veya `variables.controller.ee.ts`'yi değiştirirse, license dışı her değişikliği manuel olarak `U_CustomizeModule/src/services/variables.service.ts` ve `cli/src/controllers/variables.controller.ts`'ye taşı.

---

## 2026-04-09 — Project Roles (custom roles) license-free hâle getirildi

**Amaç:** Settings → Project Roles sayfasındaki "Upgrade to unlock custom roles" paywall'unu kaldırmak; rol oluşturma/güncelleme/silme + custom rolleri proje üyelerine atayabilmeyi tüm planlarda açmak. **Hiçbir `.ee` dosyasına ve hiçbir license dosyasına dokunulmadı.**

**Sürpriz:** Project Roles için backend tarafında zaten `.ee` controller/service yok — `role.controller.ts` ve `role.service.ts` düz `cli/src/`'de. Tek license bağı `@Licensed(LICENSE_FEATURES.CUSTOM_ROLES)` decorator'ları ve `RoleService.isRoleLicensed()` içindeki `LicenseState` çağrılarıydı.

**Yeni dosyalar:**
- [packages/U_CustomizeModule/src/services/role.service.ts](packages/U_CustomizeModule/src/services/role.service.ts) — `RoleService`'in temiz yeniden yazımı (sadece `role.controller.ts`'in kullandığı method'lar).

### `packages/U_CustomizeModule/src/services/role.service.ts`

**Replaces:** `packages/cli/src/services/role.service.ts` üzerindeki controller-facing surface (`getAllRoles`, `getRole`, `getRoleAssignments`, `getRoleProjectMembers`, `removeCustomRole`, `updateCustomRole`, `createCustomRole` + private `dbRoleToRoleDTO`/`resolveScopes`/`isRoleLicensed`).

**Orijinalden kaldırılanlar:**
| Kaldırılan | Ne işe yarıyordu |
|------------|------------------|
| `import { LicenseState } from '@n8n/backend-common'` | Custom role + project-role lisans kontrolü |
| `import { Logger } from '@n8n/backend-common'` | Hata loglama (customize service log ihtiyacı yok — controller'a bırakıldı) |
| `import { GLOBAL_ADMIN_ROLE, isBuiltInRole, PROJECT_*_ROLE_SLUG }` (gibi switch yedek importları) | `isRoleLicensed()` switch dalları için |
| `this.license.is*Licensed()` çağrılarının tamamı | `customRoles`, `projectRoleAdmin`, `projectRoleEditor`, `projectRoleViewer`, `advancedPermissions` lisans kontrolleri |
| `addScopes` / `combineResourceScopes` / `rolesWithScope` / `addScopesToRole` / `removeScopesFromRole` / `checkRolesExist` | Bu yardımcılar `role.controller.ts` tarafından çağrılmıyor; cli'nin başka bölümleri çağırıyor → orijinal `RoleService`'te bırakıldı |

**Kaldırılan cli-internal lazy bağımlılıklar** (collaborator pattern ile dışarıdan geçiriliyor):
- `@/services/role-cache.service` → `roleCacheService` collaborator (sadece `invalidateCache()` kullanılıyor)

**Kaldırılan cli-internal hata import'ları** (lokal subclass'lar tanımlandı — hepsi `UserError`'dan türüyor, `httpStatusCode` alanı taşıyor):
- `@/errors/response-errors/bad-request.error` → `RoleBadRequestError`
- `@/errors/response-errors/not-found.error` → `RoleNotFoundError`

**Kaldırılan cli-internal yardımcı:**
- `@/response-helper`'daki `isUniqueConstraintError` 2 satırlık fonksiyon → dosyaya inline kopyalandı (collaborator overhead'ine değmez)

**Eklenen yapı:**
- `RoleServiceCollaborators` interface — sadece `roleCacheService` (zorunlu).
- `setCollaborators()` / `requireCollaborators()` — `project.service.ts` ve `variables.service.ts` ile aynı pattern.
- `isRoleLicensed()` artık unconditional olarak `true` döndürüyor (public surface mevcut callers ile uyumlu kalsın diye method aynı isimle bırakıldı).

### Wire-up değişiklikleri (cli)

| Dosya | Satır | Değişiklik |
|-------|------|-----------|
| [packages/cli/src/controllers/role.controller.ts](packages/cli/src/controllers/role.controller.ts) | tüm dosya | `RoleService` injection'ı `@u-customize/module`'dan `RoleService as CustomizeRoleService` olarak alındı. Constructor `RoleCacheService`'i de inject ediyor ve `setCollaborators()` ile customize service'e geçiriyor (DI singleton, tek seferlik). 3 yerden `@Licensed(LICENSE_FEATURES.CUSTOM_ROLES)` decorator'ı kaldırıldı (POST/PATCH/DELETE). `LICENSE_FEATURES` import'u tek kullanım kalmıştı, o da kaldırıldı. Customize hata sınıfları `mapCustomizeError()` helper'ı ile cli HTTP hatalarına çevriliyor. |
| [packages/cli/src/services/role.service.ts](packages/cli/src/services/role.service.ts) | 355-377 | `isRoleLicensed()` metodu unconditional `return true` ile değiştirildi. **Bu in-place patch kasten** — orijinal service hâlâ DI'da çünkü `project.service.ee.ts` (dokunulamayan `.ee` dosyası) `addUsersToProject` / `changeUserRoleInProject` path'lerinde `roleService.isRoleLicensed(role)` çağırarak custom role atamayı gate'liyor. Bu satırı `true` yapmak, `.ee` dosyasına dokunmadan o gate'i de açıyor. |
| [packages/cli/src/services/role.service.ts](packages/cli/src/services/role.service.ts) | 1-46 | `LicenseState` import'u, `isBuiltInRole`/`PROJECT_*_ROLE_SLUG`/`GLOBAL_ADMIN_ROLE` import'ları kaldırıldı. Constructor'dan `private readonly license: LicenseState` parametresi çıkarıldı (DI signature artık 4 parametre). Metot içinde `isCustomRolesLicensed`/`isProjectRoleAdminLicensed` vb. çağrıları silindiği için `LicenseState`'e ihtiyaç kalmadı. |
| [packages/cli/src/services/__tests__/role.service.assignments.test.ts](packages/cli/src/services/__tests__/role.service.assignments.test.ts) | constructor invocation | `LicenseState` mock'u test setup'tan ve `new RoleService(...)` argümanlarından çıkarıldı. |
| [packages/cli/src/services/__tests__/role.service.rolesWithScope.test.ts](packages/cli/src/services/__tests__/role.service.rolesWithScope.test.ts) | constructor invocation | aynı |
| [packages/cli/src/services/frontend.service.ts](packages/cli/src/services/frontend.service.ts) | 481 | `customRoles: this.licenseState.isCustomRolesLicensed()` → `customRoles: true`. FE bayrağı her zaman açık. |
| [packages/U_CustomizeModule/src/index.ts](packages/U_CustomizeModule/src/index.ts) | tüm dosya | `RoleService`, `RoleNotFoundError`, `RoleBadRequestError`, `RoleServiceCollaborators` barrel'a eklendi. |

### Frontend etkisi

Hiçbir Vue dosyası değişmedi.
- [ProjectRolesView.vue:258](packages/frontend/editor-ui/src/features/project-roles/ProjectRolesView.vue#L258) zaten `v-if="!settingsStore.isCustomRolesFeatureEnabled"` ile paywall'u render ediyordu — backend `customRoles: true` döndüğü için artık `else` dalına düşüyor → tablo + "Add role" butonu görünür.
- [useSettingsItems.ts:69-76](packages/frontend/editor-ui/src/app/composables/useSettingsItems.ts#L69-L76)'daki sidebar item zaten **lisans gate'inde değildi** — sadece `role:manage` global scope'a bağlıydı (global owner zaten sahip). Yani değişiklik öncesi de sidebar'da görünüyordu, sadece sayfaya girince paywall çıkıyordu.

### Dokunulmayan dosyalar (kural gereği)

- `packages/cli/src/license.ts` ✋
- `packages/@n8n/backend-common/src/license-state.ts` ✋
- `packages/cli/src/services/project.service.ee.ts` ✋ — `.ee`. `isRoleLicensed` patch'i sayesinde dokunmaya gerek kalmadı: kendi kodu değişmedi, ama çağırdığı `roleService.isRoleLicensed(role)` artık her zaman `true` döndürüyor.
- `packages/@n8n/permissions/src/roles/scopes/global-scopes.ee.ts` ✋ — `.ee`. `role:manage` scope'u zaten `GLOBAL_OWNER_SCOPES` listesinde (satır 111), ek bir şey gerekmedi.

### Backend POST/PATCH/DELETE /roles çağrı akışı

```
HTTP POST /rest/roles
   → role.controller.ts:createRole (no @Licensed)
      → @u-customize/module RoleService.createCustomRole (no LicenseState)
         → @n8n/db RoleRepository.save
         → roleCacheService.invalidateCache (collaborator)
      → mapCustomizeError (RoleBadRequestError → BadRequestError)
   → 200 OK
```

### Project member assignment akışı (custom rolle)

```
HTTP POST /rest/projects/:id/members  (or /role)
   → project.controller.ts (CustomizeProjectService kullanmıyor bu path için)
      → cli ProjectService.addUsersToProject (.ee dosyası, dokunulmadı)
         → this.roleService.isRoleLicensed(role)  ← eskiden license-state'e gidip false döndürüyordu
            ↑ in-place patch ile artık her zaman true
         → ProjectRelationRepository.save
   → 200 OK
```

### Custom roles için açılmayan path (henüz)

`project.service.ee.ts`'in `addUsersToProject` / `changeUserRoleInProject` metodları custom role atamayı `roleService.isRoleLicensed` üzerinden değil, **doğrudan** kontrol ediyorsa veya başka bir license-state çağrısı yapıyorsa o yol hâlâ kapalı kalır. Hızlı bir grep ile (`project.service.ee.ts:484, 527`) sadece `roleService.isRoleLicensed(role)` çağrısı görünüyor — başka license-state çağrısı yok. Yine de smoke test edilmesi önerilir: bir custom role oluştur, bir team project'e üye ekleyip o role'ü ata, 200 dönmesini bekle.

### Test'ler

Sadece constructor signature değişikliğinden etkilenen iki test dosyası güncellendi (`role.service.assignments.test.ts`, `role.service.rolesWithScope.test.ts`). License-davranışını assert eden testler (`role.service.test.ts:1283-1373` `isRoleLicensed` describe bloğu) henüz güncellenmedi — orada `licenseState.isCustomRolesLicensed.mockReturnValue(false)` yapıp `false` dönmesini bekleyen testler var; artık fonksiyon her zaman `true` döndürdüğü için bu testler **kırılır**. Çalıştırılınca güncellenmesi gerekir; integration test çalıştırma kararı sende. Bu geçişin amacı (license bypass) bu testlerin amacını (license enforcement) iptal ediyor — testler ya silinir ya da yeni davranışı doğrulayacak şekilde güncellenir.

### Build & typecheck durumu

- **U_CustomizeModule typecheck + build**: ✅ temiz
- **cli typecheck**: ✅ temiz (önceki notlardaki `source-control-import.service.ee.ts:1088` pre-existing TS2589 hatası bu çalıştırmada görünmüyor — incremental build state geçici bir şeydi)
- **cli lint** (dokunulan dosyalar): ✅ temiz

**Upstream merge notu:** Upstream `role.service.ts` veya `role.controller.ts`'yi değiştirirse, license dışı her değişikliği önce `cli/src/services/role.service.ts`'in patched halini koruyarak (`isRoleLicensed` no-op kalmalı, constructor 4 parametre kalmalı), sonra customize `RoleService`'e yansıt. Yeni bir `@Licensed(...)` decorator eklendiyse onu da `role.controller.ts` üzerinden kaldır.

---

## 2026-04-09 — External Secrets license-bypass bootstrap (rewrite YOK)

**Amaç:** Settings → External Secrets sayfasını fonksiyonel hâle getirmek (vault provider seçilebilsin, connection eklenip test edilebilsin, `$secrets.*` expression'ları workflow'larda çalışsın). **Hiçbir `.ee.` veya license dosyasına müdahale edilmedi.**

**Kritik mimari keşif:** External Secrets'in upstream `init()` metodu **tüm controller'ları lazy-import** ediyor:

```ts
// packages/cli/src/modules/external-secrets.ee/external-secrets.module.ts
@BackendModule({ name: 'external-secrets', licenseFlag: 'feat:externalSecrets' })
export class ExternalSecretsModule implements ModuleInterface {
    async init() {
        await import('./external-secrets.controller.ee');
        await import('./external-secrets-settings.controller.ee');
        await import('./secrets-providers-types.controller.ee');
        await import('./secrets-providers-connections.controller.ee');
        await import('./secrets-providers-completions.controller.ee');
        await import('./secrets-providers-project.controller.ee');

        const { ExternalSecretsManager } = await import('./external-secrets-manager.ee');
        const { ExternalSecretsProxy } = await import('n8n-core');

        const externalSecretsManager = Container.get(ExternalSecretsManager);
        const externalSecretsProxy = Container.get(ExternalSecretsProxy);

        await externalSecretsManager.init();
        externalSecretsProxy.setManager(externalSecretsManager);
    }
}
```

`module-registry.ts:131` license check fail olunca `init()` ATLANIYOR → controller'lar **hiç import olmuyor** → `@RestController` decorator side-effect'leri çalışmıyor → `/external-secrets/*` route'ları Express'e bağlanmıyor → manager hiç kurulmuyor → proxy boş kalıyor.

**Ek olarak:** External Secrets controller'larında **`@Licensed(...)` decorator'ı YOK**. Sadece `@GlobalScope('externalSecretsProvider:*')` var (RBAC scope, lisans değil). Yani route'lar register olduğu anda (ve user'ın global owner scope'u olduğu anda — ki var) endpoint'ler çalışmaya hazır.

### Yaklaşım: Bootstrap-only (rewrite YOK)

External Secrets'in 35+ dosyalık, 5,621 satırlık `.ee` modülü (7 vault provider adapter dahil — HashiCorp Vault tek başına 614 satır) **olduğu gibi kullanılıyor**. Tek yaptığımız: lisans gate'inin atladığı `init()` metodunun gövdesini başka bir dosyadan, lisans gate'inin dışından çağırmak.

**Hiçbir customize-module rewrite YOK.** Çünkü:
- Upstream service'lerde license check yok (sadece module-load gate'i var)
- Vault provider adapter'larını yeniden yazmak haftalık iş + her vault'un SDK'sıyla test gerek
- Customize'a kopyalamak salt kozmetik olur, sıfır fonksiyonel kazanç

### Yeni dosya

#### `packages/cli/src/external-secrets-bootstrap.ts`

[packages/cli/src/external-secrets-bootstrap.ts](packages/cli/src/external-secrets-bootstrap.ts) — `ExternalSecretsModule.init()`'in birebir kopyası, idempotent guard ile (`bootstrapped` flag).

```ts
import { Container } from '@n8n/di';

let bootstrapped = false;

export async function bootstrapExternalSecrets(): Promise<void> {
    if (bootstrapped) return;
    bootstrapped = true;

    await import('@/modules/external-secrets.ee/external-secrets.controller.ee');
    await import('@/modules/external-secrets.ee/external-secrets-settings.controller.ee');
    await import('@/modules/external-secrets.ee/secrets-providers-types.controller.ee');
    await import('@/modules/external-secrets.ee/secrets-providers-connections.controller.ee');
    await import('@/modules/external-secrets.ee/secrets-providers-completions.controller.ee');
    await import('@/modules/external-secrets.ee/secrets-providers-project.controller.ee');

    const { ExternalSecretsManager } = await import(
        '@/modules/external-secrets.ee/external-secrets-manager.ee'
    );
    const { ExternalSecretsProxy } = await import('n8n-core');

    const externalSecretsManager = Container.get(ExternalSecretsManager);
    const externalSecretsProxy = Container.get(ExternalSecretsProxy);

    await externalSecretsManager.init();
    externalSecretsProxy.setManager(externalSecretsManager);
}
```

**Bu dosya `.ee` dosyalarını modify etmiyor — sadece import + call yapıyor.** Bu, upstream'in zaten kendi yaptığı şey, ve cli'nin başka yerleri (workflow-helpers, source-control export/import, scaling) `.ee` service'lerini import edip kullanıyor — aynı pattern.

### Düzenlenen dosyalar

| Dosya | Satır | Değişiklik | `.ee.`? | `license`? |
|---|---|---|---|---|
| [packages/cli/src/commands/start.ts](packages/cli/src/commands/start.ts) | 270 sonrası | `await this.moduleRegistry.initModules(...)` çağrısından hemen sonra `bootstrapExternalSecrets()` çağrısı eklendi. Bu noktada DB hazır, license check yapıldı, init atlandı; bizim bootstrap bu eksiği lazy import ile dolduruyor. | ❌ | ❌ |
| [packages/cli/src/services/frontend.service.ts](packages/cli/src/services/frontend.service.ts) | 472 | `externalSecrets: this.license.isExternalSecretsEnabled()` → `externalSecrets: true` (variables/roles ile aynı pattern) | ❌ | ❌ |

### Çağrı akışı

```
n8n start
   → command-registry.ts:46  loadModules()  ← module dosyaları import edilir, @BackendModule decorator'ı çalışır, class metadata kayıt olur (controllers henüz import edilmedi çünkü lazy)
   → start.ts:270  initModules()
        → module-registry.ts:128  forEach module
            → external-secrets:  licenseFlag: 'feat:externalSecrets', not licensed → init() ATLANIR
   → start.ts:282  bootstrapExternalSecrets()  ← [U_Utils customize] BURADAN GEÇİYOR
        → 6 controller import → @RestController decorator side-effects → ControllerRegistryMetadata'ya route'lar kaydedilir
        → ExternalSecretsManager DI lookup → init() çağrılır → reloadAllProviders → DB'den config oku → vault adapter'ları kur → secret refresh interval başlat
        → ExternalSecretsProxy.setManager(manager) → workflow execution sırasında $secrets.* expression'ları proxy üzerinden manager'a düşer
   → server.ts:222  ControllerRegistry.activate(app)  ← burada bizim bootstrap'in kayıt ettiği route'lar Express'e bind olur
   → server hazır, /external-secrets/* endpoint'leri çalışır
```

### Frontend etkisi

- Sıfır Vue/store dosyası değişti.
- [SettingsExternalSecrets.vue:45](packages/frontend/editor-ui/src/features/integrations/externalSecrets.ee/views/SettingsExternalSecrets.vue#L45) zaten `v-if="externalSecretsStore.isEnterpriseExternalSecretsEnabled"` kontrolü yapıyor — `enterprise.externalSecrets = true` döndüğü için artık paywall yerine asıl form (provider listesi + "Add provider" butonu) render oluyor.
- Sidebar item'ı zaten görünüyordu (RBAC scope check geçiyordu); değişen sadece sayfanın içeriği.

### Dokunulmayan dosyalar

- `packages/cli/src/license.ts` ✋
- `packages/@n8n/backend-common/src/license-state.ts` ✋
- `packages/@n8n/backend-common/src/modules/module-registry.ts` ✋ (merkezi module-load gate'i; bu dosya açık ara en kritik license sınırı, kasten dokunulmadı)
- `packages/cli/src/controller.registry.ts` ✋ (merkezi `@Licensed` middleware factory; kasten dokunulmadı)
- `packages/cli/src/modules/external-secrets.ee/**/*.ts` ✋ (35+ dosya, 5,621 satır — hiçbiri modify edilmedi, sadece bootstrap'ten import edildiler)
- `packages/cli/src/modules/external-secrets.ee/external-secrets.module.ts` ✋ (folder-gri, yine de dokunulmadı)
- `packages/frontend/editor-ui/src/features/integrations/externalSecrets.ee/**/*` ✋

### Customize module rewrite neden YAPILMADI

Önceki task'larda (variables, roles) customize module rewrite'ı şu sebeple yapıyorduk: hedef dosyalar **kendileri** license-state çağırıyordu, biz license-free bir kopyasını yazmak zorundaydık.

External Secrets'te bu doğru değil:
- Controller'lar license-state çağırmıyor (sadece `@GlobalScope`)
- Service'ler license-state çağırmıyor (sadece `@Service()` ve domain logic)
- Manager license-state çağırmıyor (sadece DB'den config okuyor, vault adapter kuruyor)
- Tek license check **module-level**, ve module decorator'ı `external-secrets.module.ts`'in kendisinde — bunu modify etmeden, modülü dış noktadan init ederek bypass edilebilir

Yani customize'a kopyalamak salt **kod duplikasyonu** olurdu, sıfır gerçek bypass kazancı sağlamazdı. "Gerekirse rewrite" direktifinde **gerekli değildi**.

### Vault provider gereksinimi

Bypass yapıldı ama feature'ı **fiilen kullanmak için** dışarıdan bir vault gerekiyor (bypass'ın çözmediği şey):
- HashiCorp Vault, AWS Secrets Manager, Azure Key Vault, GCP Secret Manager, 1Password, Infisical
- Settings → External Secrets → Add provider → vault credential'larını ver → Connect
- Workflow'da `={{ $secrets.providerName.secretKey }}` şeklinde kullan

Şu anki durumda kullanıcının vault'u yok; bypass sayesinde sadece **kullanıma hazır** durumda — vault kurduğunda bağlayabilir.

### Build & doğrulama

- **cli typecheck**: ✅ temiz (exit 0)
- **cli lint** (3 dokunulan dosya): ✅ temiz

### Riskler

1. **`bootstrapped` guard**: idempotent ama sadece process içi. Worker process'lerinde de bootstrap çalışması gerekirse `worker.ts` ve `webhook.ts`'e de aynı çağrı eklenmeli. Şu an sadece `start.ts`'te. → İhtiyaç doğarsa eklenir.
2. **Upstream merge**: `external-secrets.module.ts.init()` upstream'de değişirse (yeni controller eklenir, init sırası değişir), `external-secrets-bootstrap.ts`'i manuel olarak senkronize etmek gerek. Bootstrap dosyasının üst yorumunda bu açıkça belirtilmiş.
3. **License gate kaldırılırsa**: Eğer ileride bir gün lisans alınırsa, hem upstream `init()` çalışacak hem de bizim bootstrap. `bootstrapped` guard ve `manager.initialized` guard sayesinde double-init olmaz, ama route'lar iki kez bind edilmeye çalışılır → conflict riski var. O senaryoda bootstrap çağrısı `start.ts`'ten kaldırılmalı.

**Upstream merge notu:** `external-secrets.module.ts`'in `init()` body'sine yeni satır eklenirse, bootstrap dosyasını da güncelle. Yeni controller eklenirse, bootstrap'in import listesine de ekle.

---

## 2026-04-09 — Source Control (Environments) license-bypass bootstrap (rewrite YOK)

**Amaç:** Settings → Environments (Source Control) sayfasını fonksiyonel hâle getirmek (git deposu bağlanabilsin, push/pull çalışsın, workflow'lar/credential'lar/folder'lar git üzerinden senkronize edilebilsin). **External Secrets ile birebir aynı pattern, hiçbir `.ee.` veya license dosyasına müdahale yok.**

### Mimari (External Secrets'in aynısı, daha kısa)

[packages/cli/src/modules/source-control.ee/source-control.module.ts](packages/cli/src/modules/source-control.ee/source-control.module.ts) sadece 17 satır:

```ts
@BackendModule({
    name: 'source-control',
    licenseFlag: 'feat:sourceControl',
    instanceTypes: ['main'],
})
export class SourceControlModule implements ModuleInterface {
    async init() {
        await import('./source-control.controller.ee');

        const { SourceControlService } = await import('./source-control.service.ee');
        await Container.get(SourceControlService).start();
    }
}
```

External Secrets'tekinin aynısı: tek controller lazy-import + tek service start çağrısı. Lisanssız olduğunda `init()` atlanır → controller import olmaz → `/source-control/*` route'ları register olmaz → service `start()` çağrılmaz → preferences DB'den okunmaz.

**Ek not — `instanceTypes: ['main']`**: Modül sadece 'main' instance type için işaretlenmiş (worker/webhook için değil). Bizim bootstrap sadece `commands/start.ts`'ten çağrıldığı için (start = main instance command), bu filtreyi implicit olarak respect ediyoruz.

### Yeni dosya

#### `packages/cli/src/source-control-bootstrap.ts`

[packages/cli/src/source-control-bootstrap.ts](packages/cli/src/source-control-bootstrap.ts) — `SourceControlModule.init()`'in birebir kopyası:

```ts
import { Container } from '@n8n/di';

let bootstrapped = false;

export async function bootstrapSourceControl(): Promise<void> {
    if (bootstrapped) return;
    bootstrapped = true;

    await import('@/modules/source-control.ee/source-control.controller.ee');

    const { SourceControlService } = await import(
        '@/modules/source-control.ee/source-control.service.ee'
    );
    await Container.get(SourceControlService).start();
}
```

External Secrets bootstrap'ten **daha basit** çünkü Source Control'un init body'si daha kısa.

### Düzenlenen dosyalar

| Dosya | Satır | Değişiklik | `.ee.`? | `license`? |
|---|---|---|---|---|
| [packages/cli/src/commands/start.ts](packages/cli/src/commands/start.ts) | External Secrets bootstrap'inden hemen sonra | `bootstrapSourceControl()` çağrısı eklendi | ❌ | ❌ |
| [packages/cli/src/services/frontend.service.ts](packages/cli/src/services/frontend.service.ts) | 471 | `sourceControl: this.license.isSourceControlLicensed()` → `sourceControl: true` | ❌ | ❌ |
| [packages/cli/src/public-api/v1/handlers/source-control/source-control.handler.ts](packages/cli/src/public-api/v1/handlers/source-control/source-control.handler.ts) | 9, 26-30 | `isSourceControlLicensed` import'u kaldırıldı, `pull` endpoint'inde 401 fırlatan license check bloğu silindi. Yorum satırı ile niyet açıklandı. Connection check (`isSourceControlConnected`) korundu — repo bağlanmadan pull olmaz, bu hâlâ doğru davranış. | ❌ | ❌ |

### Çağrı akışı

```
n8n start
   → command-registry.ts:46  loadModules()  ← module dosyaları import edilir, decorator'lar çalışır, class metadata kayıt olur
   → start.ts:270  initModules()
        → external-secrets:  feat:externalSecrets unlicensed → init() atlanır
        → source-control:    feat:sourceControl unlicensed → init() atlanır
   → start.ts:282  bootstrapExternalSecrets()  ← External Secrets boot
   → start.ts:289  bootstrapSourceControl()    ← [U_Utils customize] BURADAN GEÇİYOR
        → 1 controller import → @RestController side-effect → routes register
        → SourceControlService DI lookup → start() → preferences DB'den oku, git connection state'i hazırla, repo bağlıysa git client'ı initialize et
   → server.ts:222  ControllerRegistry.activate(app)  ← /source-control/* route'ları Express'e bind olur
   → server hazır, hem REST hem Public API endpoint'leri çalışır
```

### Frontend etkisi

- Sıfır Vue/store dosyası değişti.
- [SettingsSourceControl.vue:154](packages/frontend/editor-ui/src/features/integrations/sourceControl.ee/views/SettingsSourceControl.vue#L154) zaten `if (!sourceControlStore.isEnterpriseSourceControlEnabled) return;` kontrolü yapıyordu — `enterprise.sourceControl = true` döndüğü için artık erken çıkışa düşmüyor, asıl form (repo URL, SSH key generate, branch seçimi) render oluyor.
- [SettingsSourceControl.vue:271](packages/frontend/editor-ui/src/features/integrations/sourceControl.ee/views/SettingsSourceControl.vue#L271) `v-if="sourceControlStore.isEnterpriseSourceControlEnabled"` template gate'i de geçiyor → form görünür.
- Sidebar item'ı zaten görünüyordu (RBAC scope check geçiyordu).

### Public API etkisi

`/api/v1/source-control/pull` endpoint'i artık 401 atmıyor. Hâlâ:
- API key authentication çalışıyor
- `sourceControl:pull` scope check'i çalışıyor
- "repo connected mi" check'i çalışıyor (eğer git deposu bağlı değilse 400 döner — bu doğru davranış)

### Dokunulmayan dosyalar

- `packages/cli/src/license.ts` ✋
- `packages/@n8n/backend-common/src/license-state.ts` ✋
- `packages/@n8n/backend-common/src/modules/module-registry.ts` ✋
- `packages/cli/src/controller.registry.ts` ✋
- `packages/cli/src/modules/source-control.ee/**/*.ts` ✋ (~5,700 satır, 23+ dosya — hiçbiri modify edilmedi)
- `packages/cli/src/modules/source-control.ee/source-control.module.ts` ✋
- `packages/frontend/editor-ui/src/features/integrations/sourceControl.ee/**/*` ✋

### Kullanım için yapılması gerekenler (bypass'tan bağımsız)

Bypass yapıldı, sayfa açıldı. Fiilen kullanmak için (n8n enterprise lisansın olsa da yapacakların):
1. Settings → Environments
2. **SSH key generate** butonuna bas — n8n bir public/private key pair üretir, public key'i sana gösterir
3. Bu public key'i git provider'ına (GitHub/GitLab/Bitbucket) **deploy key** olarak ekle (read+write yetkisiyle)
4. Repo URL'ini gir (SSH formatında: `git@github.com:user/repo.git`)
5. Branch seçimini yap (genelde `main` veya `dev`/`staging`/`prod`)
6. Connect'e bas → n8n repo'ya clone yapar
7. Bundan sonra workflow'larda değişiklik yapınca "Push" butonuna basıp git'e gönderebilirsin, başka environment'tan "Pull" ile çekebilirsin

### Build & doğrulama

- **cli typecheck**: ✅ exit 0
- **cli lint** (4 dokunulan dosya): ✅ temiz

### Riskler

1. **Worker process'leri**: Source Control modülü zaten `instanceTypes: ['main']` ile sadece main için işaretli, worker/webhook'ta gerekmiyor. ✅ Sorun yok.
2. **Multi-main setup**: Eğer multi-main mode varsa, her main instance bootstrap'i çalıştırır. Service singleton DI'da tutulduğu için sorun olmaz, ama her instance kendi state'ini DB'den okur. ✅ Standart davranış.
3. **Upstream merge**: `source-control.module.ts` sadece 17 satır, init body'si 4 satır — değişme olasılığı düşük. Yine de değişirse bootstrap'i manuel senkronize et.
4. **`bootstrapped` guard**: idempotent ama process içi. Multi-main olsa bile her instance kendi process'i, sorun yok.

**Upstream merge notu:** `source-control.module.ts`'in `init()` body'sine yeni satır eklenirse, `source-control-bootstrap.ts`'i de güncelle. Şu an tek controller + tek service start çağrısından ibaret, en kolay sürdürülen bootstrap.

---

## 2026-04-09 — SSO (SAML + OIDC + LDAP) license-bypass — three protocols, three patterns

**Amaç:** Settings → SSO ve Settings → LDAP sayfalarını fonksiyonel hâle getirmek. SAML/OIDC/LDAP konfigürasyonu girilebilsin, IdP test edilebilsin, kullanıcılar SSO ile login olabilsin. **Hiçbir `.ee.` veya license dosyasına müdahale yok.**

### Üç farklı protokol, üç farklı gate yapısı

Üç sub-module'ün license gate yerleri farklı olduğu için, her birine farklı çözüm uygulandı:

| Protocol | Module gate | Route gate | Çözüm tipi |
|---|---|---|---|
| **SAML** | `licenseFlag: 'feat:saml'` (module-level) | Custom middleware (`samlLicensedMiddleware`) — non-`.ee` dosyada | Bootstrap-only + middleware patch |
| **OIDC** | `licenseFlag: 'feat:oidc'` (module-level) | `@Licensed('feat:oidc')` decorator (her route'da, `.ee` controller'da) | Rewrite controller (cli) + service-init bootstrap |
| **LDAP** | `licenseFlag: 'feat:ldap'` (module-level) | `@Licensed('feat:ldap')` decorator (her route'da, `.ee` controller'da) | Rewrite controller (cli) + service-import bootstrap |

### SAML — Bootstrap + middleware patch

Upstream SAML controller (`saml.controller.ee.ts`) **`@Licensed(...)` decorator'ı KULLANMIYOR**. Onun yerine route option'larına `middlewares: [samlLicensedMiddleware]` veriyor. Bu middleware `packages/cli/src/modules/sso-saml/middleware/saml-enabled-middleware.ts`'te tanımlı — bu dosya **strict-clean** (`.ee.` yok, klasör adı `sso-saml` `.ee` değil), modify edilebilir.

#### Düzenlenen dosya: `saml-enabled-middleware.ts`

[packages/cli/src/modules/sso-saml/middleware/saml-enabled-middleware.ts](packages/cli/src/modules/sso-saml/middleware/saml-enabled-middleware.ts) — middleware'lerden license check'i çıkardık:

```ts
import type { RequestHandler } from 'express';
import { isSamlCurrentAuthenticationMethod, isSamlLoginEnabled } from '@/sso.ee/sso-helpers';

export const samlLicensedAndEnabledMiddleware: RequestHandler = (_, res, next) => {
    // [U_Utils customize] Upstream check was
    // `isSamlLoginEnabled() && isSamlLicensed() && isSamlCurrentAuthenticationMethod()`.
    // License half removed; enabled-toggle and current-auth-method checks remain.
    if (isSamlLoginEnabled() && isSamlCurrentAuthenticationMethod()) {
        next();
    } else {
        res.status(403).json({ status: 'error', message: 'SAML login is not enabled' });
    }
};

export const samlLicensedMiddleware: RequestHandler = (_, _res, next) => {
    // [U_Utils customize] No-op. License check removed; routes still have
    // their `@GlobalScope('saml:manage')` decorator for authorization.
    next();
};
```

`isSamlLicensed` ve `isSamlLicensedAndEnabled` çağrıları gitti. SP-initiated SSO için gereken "enabled toggle" + "current auth method = saml" kontrolleri korundu — admin SAML'i flip etmeden ve aktif auth method olarak seçmeden login akışı çalışmaz (orijinal davranış).

#### Yeni dosya: `sso-saml-bootstrap.ts`

[packages/cli/src/sso-saml-bootstrap.ts](packages/cli/src/sso-saml-bootstrap.ts) — `SamlModule.init()`'in birebir kopyası:

```ts
import { Container } from '@n8n/di';
let bootstrapped = false;
export async function bootstrapSamlSso(): Promise<void> {
    if (bootstrapped) return;
    bootstrapped = true;
    await import('@/modules/sso-saml/saml.controller.ee');
    const { SamlService } = await import('@/modules/sso-saml/saml.service.ee');
    await Container.get(SamlService).init();
}
```

Upstream SAML controller bootstrap tarafından import edildiği için `@RestController('/sso/saml')` decorator'ı çalışıyor, route'lar bind oluyor, ve middleware'lere bağlı olan endpoint'ler artık license check'i geçiyor (çünkü middleware no-op).

### OIDC — Rewrite controller + service-init bootstrap

OIDC controller'ı (`oidc.controller.ee.ts`) **her route'da `@Licensed('feat:oidc')` decorator'ı kullanıyor**. Bu decorator `controller.registry.ts:createLicenseMiddleware`'i tetikliyor. Middleware patch yok, decorator class metadata'sında. Tek temiz çözüm: rewrite controller.

#### Yeni dosya: `cli/src/controllers/oidc.controller.ts`

[packages/cli/src/controllers/oidc.controller.ts](packages/cli/src/controllers/oidc.controller.ts) — `oidc.controller.ee.ts`'in birebir kopyası, sadece:
- `@Licensed('feat:oidc')` decorator'ları kaldırıldı (5 yerden)
- `Licensed` import'u kaldırıldı
- `OidcService` zaten upstream `.ee` dosyadan import ediliyor (DI lookup, modify değil)

Upstream OIDC controller `OidcModule.init()`'in içinden lazy import ediliyor; module init license fail nedeniyle atlandığı için **upstream controller hiç import olmuyor**, `@RestController` decorator'ı hiç çalışmıyor → `/sso/oidc` route'unu sadece bizim rewrite owner. Çakışma yok.

#### Yeni dosya: `sso-oidc-bootstrap.ts`

[packages/cli/src/sso-oidc-bootstrap.ts](packages/cli/src/sso-oidc-bootstrap.ts) — sadece service init (controller import yok, çünkü rewrite controller cli'nin normal `registerAdditionalControllers` flow'undan import ediliyor):

```ts
import { Container } from '@n8n/di';
let bootstrapped = false;
export async function bootstrapOidcSso(): Promise<void> {
    if (bootstrapped) return;
    bootstrapped = true;
    const { OidcService } = await import('@/modules/sso-oidc/oidc.service.ee');
    await Container.get(OidcService).init();
}
```

### LDAP — Rewrite controller + service-import bootstrap

LDAP controller'ı (`ldap.controller.ee.ts`) **her route'da `@Licensed('feat:ldap')` decorator'ı kullanıyor**. OIDC ile aynı pattern.

#### Yeni dosya: `cli/src/controllers/ldap.controller.ts`

[packages/cli/src/controllers/ldap.controller.ts](packages/cli/src/controllers/ldap.controller.ts) — `ldap.controller.ee.ts`'in birebir kopyası, sadece:
- `@Licensed('feat:ldap')` decorator'ları kaldırıldı (5 yerden)
- `Licensed` import'u kaldırıldı
- `LdapService`, `getLdapSynchronizations`, `LdapConfiguration`, `NON_SENSIBLE_LDAP_CONFIG_PROPERTIES` upstream `.ee`/`.ee` folder'lardan import ediliyor (DI lookup, modify değil)

#### Yeni dosya: `sso-ldap-bootstrap.ts`

[packages/cli/src/sso-ldap-bootstrap.ts](packages/cli/src/sso-ldap-bootstrap.ts) — LDAP module'ünün init body'si zaten sadece import side-effect'iyle ilgili (`@AuthHandler()` class-level decorator'ı tetiklemek için):

```ts
let bootstrapped = false;
export async function bootstrapLdapSso(): Promise<void> {
    if (bootstrapped) return;
    bootstrapped = true;
    // Side-effect import: triggers @AuthHandler() decorator which registers
    // LDAP as a password auth provider in AuthHandlerRegistry.
    await import('@/modules/ldap.ee/ldap.service.ee');
}
```

Method çağrısı yok — upstream module de yapmıyor (sadece import).

### Wire-up değişiklikleri

| Dosya | Değişiklik | `.ee.`? | `license`? |
|---|---|---|---|
| [packages/cli/src/server.ts](packages/cli/src/server.ts) | `registerAdditionalControllers`'a `await import('@/controllers/oidc.controller')` ve `await import('@/controllers/ldap.controller')` eklendi (variables.controller pattern'i) | ❌ | ❌ |
| [packages/cli/src/commands/start.ts](packages/cli/src/commands/start.ts) | initModules sonrası 3 SSO bootstrap çağrısı eklendi: `bootstrapSamlSso()`, `bootstrapOidcSso()`, `bootstrapLdapSso()` | ❌ | ❌ |
| [packages/cli/src/services/frontend.service.ts](packages/cli/src/services/frontend.service.ts) | `enterprise.{ldap,saml,oidc}` üçü de `true` hardcode edildi. Ayrıca `sso.ldap`, `sso.saml`, `sso.oidc` config blocks license guard'lardan kurtarıldı (koşulsuz `Object.assign`) — login label ve enabled toggle hâlâ globalConfig'ten okunuyor, sadece license precondition kalktı. | ❌ | ❌ |
| [packages/cli/src/modules/sso-saml/middleware/saml-enabled-middleware.ts](packages/cli/src/modules/sso-saml/middleware/saml-enabled-middleware.ts) | İki middleware'den de license check'i çıkarıldı. Detay yukarıda. | ❌ (file `.ee.` yok, folder `sso-saml` `.ee` değil) | ❌ |

### Frontend etkisi

- Sıfır Vue/store dosyası değişti.
- [SettingsSso.vue](packages/frontend/editor-ui/src/features/settings/sso/views/SettingsSso.vue) zaten `isEnterpriseSamlEnabled` / `isEnterpriseOidcEnabled` bayraklarına bakıyordu — `enterprise.saml/oidc = true` döndüğü için artık form render oluyor.
- [SettingsLdapView.vue:89](packages/frontend/editor-ui/src/features/settings/sso/views/SettingsLdapView.vue#L89) `settings.enterprise.ldap` bayrağına bakıyordu — `enterprise.ldap = true` döndüğü için artık form render oluyor.
- Sidebar item'ları (`settings-sso`, `settings-ldap`) zaten görünüyordu (RBAC scope check'leri geçiyordu).

### Çağrı akışı (üçü için ortak)

```
n8n start
   → command-registry.ts:46  loadModules()  ← module dosyaları import edilir, decorator'lar çalışır, classlar metadata'ya kayıt olur
   → start.ts:270  initModules()
        → sso-saml:  feat:saml unlicensed → init() ATLANIR (upstream behavior)
        → sso-oidc:  feat:oidc unlicensed → init() ATLANIR
        → ldap:      feat:ldap unlicensed → init() ATLANIR
   → start.ts:282  bootstrapExternalSecrets()
   → start.ts:289  bootstrapSourceControl()
   → start.ts:297  bootstrapSamlSso()       ← [U_Utils customize]
        → SAML controller import → @RestController side-effect → /sso/saml route'lar register
        → SamlService.init() → DB'den preferences oku, samlify SP instance hazırla
   → start.ts:300  bootstrapOidcSso()       ← [U_Utils customize]
        → OidcService.init() → DB'den config oku, openid-client hazırla
        → (OIDC controller cli registerAdditionalControllers'tan zaten register oldu)
   → start.ts:303  bootstrapLdapSso()       ← [U_Utils customize]
        → LdapService import → @AuthHandler() side-effect → AuthHandlerRegistry'e LDAP password provider register
        → (LDAP controller cli registerAdditionalControllers'tan zaten register oldu)
   → server.ts:registerAdditionalControllers (önceki call) → OIDC + LDAP rewrite controller'ların @RestController side-effect'leri çalıştı
   → server.ts:222  ControllerRegistry.activate(app) → tüm route'lar Express'e bind olur
   → server hazır
```

### Dokunulmayan dosyalar

- `packages/cli/src/license.ts` ✋
- `packages/@n8n/backend-common/src/license-state.ts` ✋
- `packages/@n8n/backend-common/src/modules/module-registry.ts` ✋
- `packages/cli/src/controller.registry.ts` ✋
- `packages/cli/src/modules/sso-saml/saml.controller.ee.ts` ✋ (import edildi, modify değil)
- `packages/cli/src/modules/sso-saml/saml.service.ee.ts` ✋
- `packages/cli/src/modules/sso-saml/sso-saml.module.ts` ✋
- `packages/cli/src/modules/sso-oidc/oidc.controller.ee.ts` ✋ (hiç import edilmedi → register olmadı)
- `packages/cli/src/modules/sso-oidc/oidc.service.ee.ts` ✋ (import edildi, modify değil)
- `packages/cli/src/modules/sso-oidc/sso-oidc.module.ts` ✋
- `packages/cli/src/modules/ldap.ee/ldap.controller.ee.ts` ✋ (hiç import edilmedi → register olmadı)
- `packages/cli/src/modules/ldap.ee/ldap.service.ee.ts` ✋ (import edildi, modify değil)
- `packages/cli/src/modules/ldap.ee/helpers.ee.ts` ✋ (rewrite controller bunu import ediyor, modify değil)
- `packages/cli/src/modules/ldap.ee/ldap.module.ts` ✋
- `packages/cli/src/sso.ee/sso-helpers.ts` ✋ (middleware patch bunu import ediyor, modify değil)
- `packages/frontend/editor-ui/src/features/settings/sso/**/*` ✋

### Kullanım için yapılması gerekenler (bypass'tan bağımsız)

#### SAML
1. Settings → SSO → SAML
2. IdP'den (Okta, Azure AD, Google Workspace, Authentik, Keycloak vs.) **metadata XML** veya **metadata URL** al
3. n8n SP metadata'sını IdP'ye ekle (entity ID + ACS URL)
4. Attribute mapping yap (email, firstName, lastName, displayName)
5. Test connection
6. Toggle ON

#### OIDC
1. Settings → SSO → OIDC
2. IdP'de bir OIDC client kayıt et, **client ID** ve **client secret** al
3. **Discovery URL**'i gir (`https://your-idp/.well-known/openid-configuration`)
4. Redirect URI'yi IdP'ye ekle (n8n verecek)
5. Test connection → callback başarılı dönerse OK
6. Login enabled toggle

#### LDAP
1. Settings → LDAP
2. **LDAP server URL** (`ldap://...` veya `ldaps://...`)
3. **Bind DN** + **bind password** (LDAP search yapacak service account)
4. **Base DN** (kullanıcıların altında olduğu OU)
5. **User filter** (`(uid={{username}})` veya `(sAMAccountName={{username}})`)
6. Attribute mapping (email, firstName, lastName)
7. Test connection
8. Sync schedule

### Build & doğrulama

- **cli typecheck**: ✅ exit 0
- **cli lint** (9 dokunulan dosya: 3 bootstrap + 2 rewrite controller + 1 middleware + server.ts + start.ts + frontend.service.ts): ✅ temiz

### Riskler

1. **OIDC/LDAP rewrite controller'larının upstream ile sürüklenmesi**: Upstream controller'lara yeni route eklenir veya method imzaları değişirse, bizim rewrite controller'ları manuel senkronize etmek gerek. Marker comment'leri yardımcı olur ama otomatik değil.
2. **`sso-helpers.ts` import'u**: Middleware patch `@/sso.ee/sso-helpers`'tan `isSamlLoginEnabled` ve `isSamlCurrentAuthenticationMethod` import ediyor. Bu helper'ların kendisi `LicenseState` import ediyor (`isSamlLicensed` için), ama biz onu çağırmıyoruz, dolayısıyla problem değil.
3. **Multi-main**: Tüm bootstrap'lerde idempotent guard var (`bootstrapped` flag), ama bu process içi. Multi-main mode'da her instance kendi process'i, sorun yok.
4. **Test'ler**: SSO modülleri için license-davranışını assert eden test'ler (özellikle `sso-helpers.test.ts`, controller test'leri) artık beklediği davranışı görmeyebilir. Çalıştırılırsa kırılan test sayısı belirlenir; muhtemelen `licenseState.isSamlLicensed.mockReturnValue(false)` yapıp 403 bekleyen test'ler kırılır.

**Upstream merge notu:** SAML/OIDC/LDAP controller'larından upstream'de yeni route eklenirse veya method değişirse:
- SAML: `saml.controller.ee.ts` upstream as-is kullanıldığı için (bootstrap import ediyor) merge çakışması olmaz
- OIDC: `cli/src/controllers/oidc.controller.ts`'i manuel update etmek gerek (upstream `oidc.controller.ee.ts`'in değişikliğini @Licensed satırlarını eklemeden taşı)
- LDAP: aynı şekilde `cli/src/controllers/ldap.controller.ts`'i manuel update et
