# Build Customizations

Derleme, bundler, script, dev tooling ile ilgili değişiklikler.

---

## 2026-04-09 — CLI build heap limit artırıldı

**Dosya:** `packages/cli/package.json`

**Ne değişti:** `scripts.build` komutunun başına `NODE_OPTIONS='--max-old-space-size=8192'` eklendi.

**Önce:**
```json
"build": "tsc -p tsconfig.build.json && tsc-alias -p tsconfig.build.json && pnpm run build:data"
```

**Sonra:**
```json
"build": "NODE_OPTIONS='--max-old-space-size=8192' tsc -p tsconfig.build.json && tsc-alias -p tsconfig.build.json && pnpm run build:data"
```

**Neden:** `pnpm build` sırasında `packages/cli`'deki `tsc` komutu varsayılan ~2GB Node heap limitini aşıp OOM ile çöküyordu (exit 134). Turbo spawn ettiği child process'e shell `NODE_OPTIONS`'ını aktarmadığı için çözümü script'in kendisine gömdük.

**Upstream merge notu:** Upstream bu satırı değiştirirse `NODE_OPTIONS` prefix'ini korumayı unutma.
