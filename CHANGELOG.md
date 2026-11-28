# Changelog

All notable changes to **Browser Migrator** will be documented in this file.

## [0.1.2] - 2026-11-28

### Added
- **选择浏览器页直接展示可复制密码导出/导入网址**：选定源/目标浏览器后实时显示对应地址（如 Edge `edge://settings/autofill/passwords`、Chrome `chrome://password-manager/settings`），支持一键复制。
- **迁移前自动安全关闭目标浏览器**：默认开启，写入前自动安全退出运行中的 Chrome 并等待 Windows 释放 SQLite 文件锁，避免 `EPERM` / `EBUSY` 批量失败。
- **隐私加固**：明文密码 CSV 导出改为默认关闭（按需勾选），并在完成页提供「**安全粉碎明文 CSV**」（零字节覆写后删除）功能。
- **开源发布与自动化维护**：新增 `.gitignore`、MIT `LICENSE`、`SECURITY.md`、`CONTRIBUTING.md`、`CHANGELOG.md` 以及 GitHub Actions CI & Windows `.exe` 自动发布工作流。

### Fixed
- 修复目标 Chrome `Favicons` 缓存因未提交日志导致 `database disk image is malformed` 报错的问题：通过 `PRAGMA quick_check` 检测并在损坏时自动用源浏览器健康图标库重建。
- 优化 SQLite / JSON 原子写入：增加重试机制与异常时自动清理 `.bm-tmp-*` 临时文件。
- 理顺收尾顺序：存在 `v20` 密码时不再提前弹出默认浏览器设置，并移除完成页密码卡片的重复操作按钮行。

## [0.1.1] - 2026-11-27

### Added
- 扩展程序在线自动匹配 Chrome Web Store ID（`onlineExtensionLookup`），内置 Edge → CWS 映射表扩充至 30+ 热门扩展。
- 迁移完成后一键启动目标浏览器触发扩展自动安装。
- 合规拉起 Windows 默认应用设置（`ms-settings:defaultapps`）引导切换默认浏览器。

## [0.1.0] - 2026-11-27

### Added
- 首个可用桌面端版本（Electron + React + TypeScript），支持 Windows 下 **Microsoft Edge → Google Chrome** 全量迁移。
- 支持书签、浏览历史与下载记录、网站图标（Favicons）、DPAPI 密码重加密、表单自动填充与自定义搜索引擎、扩展程序与本地设置、基础偏好设置 7 大类迁移。
- 支持多 Profile 自动识别、实时扫描预览、时间戳快照备份与一键回滚。
- 架构层预留多浏览器适配器接口（Brave、Arc、Firefox）。
