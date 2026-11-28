# 贡献与二次开发指南 (Contributing Guide)

欢迎提交 PR、补充 Edge → Chrome 扩展映射表，或接入新的浏览器适配器！

---

## 1. 本地开发环境

- Node.js 20+（推荐 v22 / v24）
- Windows 10 / 11（使用系统内置 DPAPI 与 PowerShell，**无需安装 Visual Studio C++ 编译工具链**）

```bash
# 安装依赖
npm install

# 运行类型检查、单元测试与构建
npm run typecheck
npm test
npm run build

# 启动桌面端开发模式
npm run dev
```

---

## 2. 如何新增一个浏览器适配器

项目采用统一适配器架构，所有浏览器驱动位于 `src/core/adapters/`：

1. **Chromium 内核浏览器（如 Brave、Vivaldi、Arc、Opera）**：
   - 继承 `ChromiumBrowserAdapter`（见 `src/core/adapters/chromium-base.ts`）。
   - 设置 `id`、`name`、`supported = true`、`processNames`、`accentColor` 与 `getDefaultUserDataDir()`。
2. **非 Chromium 内核浏览器（如 Firefox）**：
   - 实现 `BrowserAdapter` 接口（见 `src/core/adapters/types.ts`）及对应的数据读取/写入器。
3. 在 `src/core/adapters/registry.ts` 中注册适配器，并在 `src/core/browser-launch.ts` 补充可执行文件路径与密码页 URL 映射。
4. 在 `tests/` 补充单元测试，确保 `npm test` 全部通过。

---

## 3. 如何扩充 Edge → Chrome 扩展 ID 映射表

直接编辑 `src/core/migrators/extension-map.ts`，新增一行即可：

```ts
'<32位 Edge 商店扩展 ID>': {
  chromeId: '<32位 Chrome 商店扩展 ID>',
  label: '扩展名称',
},
```

---

## 4. 如何发布新版本（自动化打包 `.exe`）

本项目已配置 GitHub Actions 自动发布流水线（`.github/workflows/release.yml`）。维护者只需执行：

```bash
# 1. 更新版本号并更新 CHANGELOG.md
npm version patch   # 或 minor / major（会自动创建 git tag）

# 2. 推送代码与 tag 到 GitHub
git push origin main --follow-tags
```

GitHub Actions 将自动在 Windows Runner 上运行测试、使用 `electron-builder` 打包 **NSIS 安装包** 与 **便携版 `.exe`**，并自动发布到 GitHub Releases！
