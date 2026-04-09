# Changelog

Tüm özelleştirmeler kronolojik sırada. En yeni en üstte.

Format: `YYYY-MM-DD — [kategori] dosya — kısa açıklama`

---

## 2026-04-09

- **[backend]** `packages/U_CustomizeModule/` — yeni workspace paketi oluşturuldu (`@u-customize/module`). License-free yeniden yazımlar için staging alanı.
- **[backend]** `packages/U_CustomizeModule/src/services/project.service.ts` — `project.service.ee.ts`'nin license-free yeniden yazımı. Quota check, role licensing ve cli-internal lazy import'lar temizlendi. Build bağımsız çalışıyor.
- **[frontend]** `packages/frontend/editor-ui/src/features/collaboration/projects/components/ProjectNavigation.vue` — Sidebar Chat item'ı gizlendi (`U_UTILS_HIDE_CHAT` flag).
- **[frontend]** `packages/frontend/editor-ui/src/app/components/MainSidebar.vue` — Sidebar Help, Insights, Templates item'ları gizlendi (`U_UTILS_HIDDEN_MENU_ITEMS` set üzerinden filtre).
- **[build]** `packages/cli/package.json` — `build` script'ine `NODE_OPTIONS='--max-old-space-size=8192'` eklendi. TypeScript derlemesi heap OOM veriyordu.
