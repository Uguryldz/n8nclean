# U_Utils — Nodex Customization Tracker

Bu klasör, upstream nodex koduna yaptığımız tüm özelleştirmeleri takip eder.
Amaç: hangi dosyaya ne yapıldığını kısa ve net biçimde kaydetmek, upstream
merge'lerinde neyin korunacağını bilmek.

## Yapı

```
U_Utils/
├── README.md              # Bu dosya — genel bakış ve kategori indeksi
├── CHANGELOG.md           # Kronolojik log (tarih sıralı, tüm değişiklikler)
└── categories/
    ├── build.md           # Build, bundler, script, dev tooling değişiklikleri
    ├── backend.md         # packages/cli, packages/core değişiklikleri
    ├── frontend.md        # packages/frontend, editor-ui, design-system
    ├── nodes.md           # Node tanımları, custom node'lar
    ├── config.md          # Konfig, env, settings değişiklikleri
    └── infra.md           # Docker, CI, deployment
```

## Kural

Her customize sonrası:

1. İlgili **kategori dosyası**na kısa özet ekle (tarih, dosya, ne değişti, neden).
2. **CHANGELOG.md**'ye aynı değişikliği tek satırlık girdi olarak ekle.
3. Gerçek kod değişikliği yine ilgili kaynak dosyada yapılır — buraya sadece
   **not** düşülür, kod kopyalanmaz.

## Lisans Kuralı → `packages/U_CustomizeModule/`

- **License-state dosyalarına dokunulmaz.** (`license.ts`, `license-state.ts`,
  `useLicense*`, `@Licensed` decorator tanımı vb.)
- **Upstream `.ee` dosyaları da değiştirilmez.** İçlerinde license kontrolü
  olduğu için, düzenlenmesi lisans ihlali riski doğurur.
- Çözüm: `packages/U_CustomizeModule/` adında ayrı bir workspace paketi.
  Orada `.ee` dosyalarının **temiz yeniden yazımları** durur. İsim konvansiyonu:
  `project.service.ee.ts` → `project.service.ts` (yani `.ee` düşer).
- Yeni dosya license hiçbir şey import etmez, license-state sınıflarına değmez,
  license-adjacent kod içermez. Cli-internal bağımlılıklar collaborator
  pattern ile dışarıdan enjekte edilir.
- Wire-up (tüketici tarafta import swap) yapıldığında hem U_Utils backend
  kategorisine hem de CHANGELOG'a ayrı bir kayıt düşer.

## Kategori İndeksi

| Kategori | Açıklama | Dosya |
|----------|----------|-------|
| Build | Derleme, bundler, script ayarları | [build.md](categories/build.md) |
| Backend | CLI ve core paket değişiklikleri | [backend.md](categories/backend.md) |
| Frontend | Editor UI ve design-system | [frontend.md](categories/frontend.md) |
| Nodes | Node tanım/davranış değişiklikleri | [nodes.md](categories/nodes.md) |
| Config | Konfig ve env değişiklikleri | [config.md](categories/config.md) |
| Infra | Docker, CI, deployment | [infra.md](categories/infra.md) |
