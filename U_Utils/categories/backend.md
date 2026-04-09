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
