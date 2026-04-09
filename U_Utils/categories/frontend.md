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

---

## 2026-04-09 — Settings sidebar: Usage and Plan + Chat gizlendi

**Dosya:** [packages/frontend/editor-ui/src/app/composables/useSettingsItems.ts](packages/frontend/editor-ui/src/app/composables/useSettingsItems.ts)

**Ne değişti:**

`MainSidebar.vue`'deki pattern'in birebir eşi: dosyanın başında bir gizli-id seti tanımlandı, sonra `visibleSettingsItems` computed'ı bu set'i filter zincirine ekledi. Orijinal `settingsItems` listesi (ve `chatHub` modülünün `module.descriptor.ts` üzerinden register ettiği `'settings-chat-hub'` item'ı) hiç dokunulmadan duruyor — sadece render yolunda elenmiş oluyor.

```ts
// [U_Utils customize] Hide selected settings sidebar items
const U_UTILS_HIDDEN_SETTINGS_ITEMS = new Set([
    'settings-usage-and-plan',
    'settings-chat-hub',
]);

const visibleSettingsItems = computed(() =>
    settingsItems.value.filter(
        (item) => item.available && !U_UTILS_HIDDEN_SETTINGS_ITEMS.has(item.id),
    ),
);
```

**Gizlenen item'lar:**
| ID | Kaynak | Label kaynağı |
|----|--------|---------------|
| `settings-usage-and-plan` | [useSettingsItems.ts](packages/frontend/editor-ui/src/app/composables/useSettingsItems.ts) (yerleşik liste) | `i18n.baseText('settings.usageAndPlan.title')` |
| `settings-chat-hub` | [features/ai/chatHub/module.descriptor.ts](packages/frontend/editor-ui/src/features/ai/chatHub/module.descriptor.ts) (modül kaydı, `uiStore.settingsSidebarItems` üzerinden merge ediliyor) | `i18n.baseText('settings.chatHub')` |

**Neden:** Kullanıcı self-hosted enterprise build'inde plan/quota ekranını ve chat hub ayarlarını sidebar'da göstermek istemiyor.

**Yaklaşım notu:**
- Hem yerleşik hem modül-register edilmiş item'lar tek bir merkezi filter'dan geçtiği için (`visibleSettingsItems`), iki farklı kaynaktan gelen item'lar aynı set ile gizlenebiliyor. `chatHub/module.descriptor.ts` dosyasına dokunulmadı.
- Route'lar (`VIEWS.USAGE`, `CHAT_SETTINGS_VIEW`) hâlâ register edilmiş; sidebar'da link yok ama doğrudan URL ile erişilebilirler. İstenirse ek olarak route guard'ı da ekleyebiliriz.
- Yeni gizlenecek settings item eklenmek istenirse: `U_UTILS_HIDDEN_SETTINGS_ITEMS` set'ine id'sini ekle.

**Upstream merge notu:** Upstream `visibleSettingsItems` computed'ını değiştirirse U_UTILS marker'ını koruyarak merge et. Yeni built-in settings item'ları geliyorsa ve gizlenecekse aynı set'e eklenir.
