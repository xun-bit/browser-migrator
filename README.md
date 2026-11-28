# Browser Migrator

> 快速、安全、无痛的桌面端浏览器数据迁移工具（Electron + React + TypeScript）。
> 专注 **Windows 下 Microsoft Edge → Google Chrome** 一键全量迁移，并预留多浏览器可扩展适配器架构。

[![CI](https://img.shields.io/badge/CI-GitHub%20Actions-2088FF?logo=githubactions&logoColor=white)](.github/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-22c55e.svg)](LICENSE)
[![Platform](https://img.shields.io/badge/Platform-Windows%2010%2F11-0078D4?logo=windows)](https://github.com)

---

## ✨ 核心特性

| 模块 | 实现能力 |
| --- | --- |
| **多配置文件识别** | 自动解析 `Local State`，发现所有 Edge / Chrome Profile 及账户名 |
| **书签与收藏夹** | 支持「独立导入文件夹」或「直接去重合并」，自动重建唯一 GUID / ID |
| **历史与下载记录** | 基于 WASM SQLite 事务级增量合并 `urls`、`visits`、`downloads`，自动重映射外键 |
| **网站图标 (Favicons)** | 合并站点图标缓存；若目标缓存损坏自动安全重建 |
| **保存的密码** | Windows CurrentUser DPAPI 解密 Edge 密钥 → 重加密写入 Chrome；识别 `v20` 密码并提供一键复制官方导出/导入网址；明文 CSV 默认关闭并支持**零字节覆写粉碎** |
| **自动填充与搜索引擎** | 合并 `Web Data` 中的表单自动填充与自定义搜索引擎关键字 |
| **扩展程序与配置** | 内置 30+ 热门映射 + 可选在线匹配 Chrome 商店 ID → 写入注册表触发 Chrome 启动自动安装，同步复制同 ID 扩展配置，未匹配项生成一键直达 HTML 清单 |
| **安全防锁死与一键回滚** | 迁移前自动关闭运行中的目标浏览器并创建完整时间戳快照，随时一键恢复 |

---

## 🔒 隐私与安全承诺

- **本地优先**：书签、历史、密码与本地加解密 **100% 在本机完成**，零遥测、零云端上传。
- **明文零残留**：明文 CSV 备份默认关闭；如需导出，迁移后可在界面一键**覆写粉碎**。
- **尊重系统安全机制**：不绕过 Windows App-Bound (`v20`) 进程签名校验，不篡改默认浏览器 `UserChoice` 哈希。
- 详见 [SECURITY.md](SECURITY.md)。

---

## 🚀 快速使用

### 方式一：直接下载安装包（推荐）
前往本仓库右侧 **Releases** 页面下载最新版 Windows 安装包（`Setup.exe`）或免安装便携版（`Portable.exe`）。

### 方式二：本地源码运行与打包

```bash
# 1. 克隆仓库并安装依赖（零 C++ 原生编译依赖）
npm install

# 2. 运行类型检查与自动化测试
npm run typecheck
npm test

# 3. 启动桌面端开发模式
npm run dev

# 4. 打包 Windows 安装包与便携版 .exe（产物输出到 release/）
npm run dist
```

> **Windows PowerShell 提示**：如果系统限制了 `.ps1` 脚本执行，将上述命令中的 `npm` 替换为 `npm.cmd` 即可。

---

## 🏗️ 可扩展架构

```text
src/
├── core/
│   ├── adapters/        # 多浏览器适配器（Edge/Chrome 已启用，Brave/Arc/Firefox 已预留）
│   ├── crypto/          # Windows DPAPI + Chromium AES-256-GCM (v10/v11) + v20 检测
│   ├── db/              # sql.js (WASM) 原子读写与重试封装
│   ├── migrators/       # 书签、历史、图标、密码、自动填充、扩展、偏好设置独立迁移器
│   ├── backup.ts        # 目标配置时间戳快照与一键回滚
│   ├── browser-launch.ts# 浏览器启动与 Windows 默认应用设置引导
│   ├── process.ts       # 运行进程检测与安全退出
│   └── engine.ts        # 迁移总调度引擎
├── main/                # Electron 主进程与 contextIsolation Preload 桥
├── renderer/            # React + TypeScript 三步式桌面向导 UI
└── shared/              # 前后端共享类型定义
```

---

## 📦 版本维护与自动发版

仓库已内置 GitHub Actions 自动化工作流：
- 每次 `push` / `PR` 自动执行类型检查、单元测试与构建验证（[ci.yml](.github/workflows/ci.yml)）。
- 推送 `v*` 标签（例如 `git tag v0.1.2 && git push origin v0.1.2`）时，自动打包 Windows 安装包与便携版 `.exe` 并创建 GitHub Release（[release.yml](.github/workflows/release.yml)）。

更多历史版本细节见 [CHANGELOG.md](CHANGELOG.md) 与 `docs/` 目录。

---

## 📄 License

[MIT](LICENSE)
