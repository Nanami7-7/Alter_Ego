# 构建依赖整理（v1.0.5，2026-12-07）

## 范围与原因

- 删除没有被本站源代码/脚本直接引用的 `@astrojs/compiler-rs`、`satteri`、`@napi-rs/wasm-runtime` 三项直接声明。Astro 或 Markdown 扩展实际需要的间接依赖继续由上游声明管理；并未删除所有同名依赖。
- `expressive-code-language-badge@1.1.0` 的发布包运行入口和类型声明仅引用 Expressive Code，没有引用 Starlight。其 Starlight peer 声明却自动带入旧文档主题、Astro 5 配套 MDX 等组件。`.pnpmfile.cjs` 仅对该名称与精确版本移除此 peer，保留插件本身及其 Expressive Code peer。升级插件时必须重新检查，不扩大为全局忽略。
- 没有保留“将 peer 标为 optional”的尝试：pnpm 9 仍保留旧 peer 解析，最终采用明确且限定版本的 readPackage hook。安装时必须保留 `.pnpmfile.cjs`，CI checkout 会包含此文件。
- 保留 Cloudflare/Workers 适配器及 Wrangler：配置仍有 `CF_WORKERS` 分支；本次未取消该部署能力。保留 Satori：`src/pages/og/[...slug].ts` 实际用于分享图生成。MDX 7 的可选 Markdown peer 仍保留，未强推 MDX 8。

## 结果

锁文件 `packages` 区域：1456 → 1387 个包版本条目，移除 69 项，新增 0 项。这不是磁盘目录数，也不代表 pnpm 缓存已清理。
根 audit：150 → 149 条公告条目；low 17 / moderate 63 / high 99 / critical 1。未隐藏审计告警；独立 Waline 服务没有改动。本轮主要减少安装/维护复杂度，不能据此宣称网页带宽或首屏速度明显改善。
仍有 Expressive Code 与 Astro/core 的既有 peer 范围警告；实际检查/构建另行验证，不能把通过当作上游正式兼容承诺。

## 验证与证据

- `pnpm install --frozen-lockfile` 通过。
- `pnpm security:build` 增加真实语言标签代码块渲染、样式生成及锁文件不再带 Starlight 的检查，与既有 RSS/AVIF/Windows 参数安全回归一起执行。
- 包清单、审计、安装、全站门禁和浏览器证据保存在 `.artifacts/dependency-cleanup/`，仅供本机排查，不上架。
- 依赖原始元数据来自 npm registry 的插件 1.1.0、Cloudflare 14.0.0 发布记录；实际代码核查来自本机完整性锁定的发布包。

## 发布与验收

完整门禁 `.artifacts/release/20261207T121259825016Z/report.json` 通过：8 项发布工具单测、留言补丁校验、构建专项回归、Astro check、TypeScript、生产构建及资源/私有文件扫描。1226 文件，259211744 字节；保留既有 12 条未被页面链接的 CSS 资源警告。

`.artifacts/dependency-cleanup/browser-report.json`：电脑/手机各 7 内页、相册预览及原图对话框、隐藏相册锁定、留言预览与站内跳转、4K 视频点击播放/音量/跳过均通过，无页面异常、无真实写入。电脑和手机关于页截图已人工查看。额外 `pnpm security:waline` 模拟浏览器安全检查通过。

已发布 v1.0.5：54 个变化文件，打包 3497210 字节，未重传原图和视频，未删除线上文件。发布前逐文件摘要核对、私有暂存、回滚演练与发布后摘要检查均通过。备份：`/var/backups/nanami-site/build-security-cleanup-20261207T121520Z`。

公网 `online --match-build` 15 项通过，含 8 页面逐字节匹配、4K Range 206、状态和留言只读接口、4 项私有路径探测。日志 `.artifacts/dependency-cleanup/online.log`。没有发送测试留言或邮件。

仅当线上文件仍匹配本次发布时，可运行：`python3 /var/backups/nanami-site/build-security-cleanup-20261207T121520Z/deploy.py rollback`。
