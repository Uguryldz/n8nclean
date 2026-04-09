# Frontend Customizations

`packages/frontend`, `editor-ui`, `@n8n/design-system` altındaki değişiklikler.

---

## 2026-04-09 — Main sidebar: Help, Insights, Templates, Chat gizlendi

**Dosyalar:**
- `packages/frontend/editor-ui/src/app/components/MainSidebar.vue`
- `packages/frontend/editor-ui/src/features/collaboration/projects/components/ProjectNavigation.vue`

**Ne değişti:**

### MainSidebar.vue
Help, Insights, Templates item'larını gizlemek için `visibleMenuItems` filter'ına sabit bir gizli-id seti eklendi. Orijinal `mainMenuItems` listesine dokunulmadı.

```ts
// [U_Utils customize] Hide selected sidebar items
const U_UTILS_HIDDEN_MENU_ITEMS = new Set(['help', 'insights', 'templates']);

const visibleMenuItems = computed<IMenuItem[]>(() =>
    mainMenuItems.value.filter(
        (item) => item.available !== false && !U_UTILS_HIDDEN_MENU_ITEMS.has(item.id),
    ),
);
```

### ProjectNavigation.vue
Chat item'ını gizlemek için `isChatLinkAvailable` computed'ına bir short-circuit flag eklendi.

```ts
// [U_Utils customize] Chat sidebar item hidden
const U_UTILS_HIDE_CHAT = true;
const isChatLinkAvailable = computed(
    () =>
        !U_UTILS_HIDE_CHAT &&
        settingsStore.isChatFeatureEnabled &&
        hasPermission(['rbac'], { rbac: { scope: 'chatHub:message' } }),
);
```

**Neden:** Kullanıcı bu dört item'ın sidebar'da görünmesini istemiyor.

**Yaklaşım notu:**
- License-state'e dokunulmadı (kurala uygun).
- Orijinal item tanımları ve template korundu, sadece render yolunda filtre var — geri almak kolay.
- Yeni gizlenecek item eklenmek istenirse:
  - Main menu için `U_UTILS_HIDDEN_MENU_ITEMS` set'ine id ekle.
  - Project navigation item'ları için aynı kalıpta yeni flag ekle veya bir set'e çek.

**Upstream merge notu:** Upstream `visibleMenuItems` filter'ını veya `isChatLinkAvailable` computed'ını değiştirirse U_UTILS marker'larını koruyarak merge et.
