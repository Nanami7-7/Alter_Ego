# Astro 与构建依赖安全维护（2026-12-07，v1.0.4）

本轮更新静态站点构建环境和产物，保留 Alter Ego、默认 4K 开屏、公开相册原图、隐藏相册保护与留言安全补丁。Waline 后端已在上一轮独立修复，本轮不改数据库或邮件配置。网站当前以 Nginx 提供 dist 静态文件，没有上线 Astro/Node 动态应用。

## 实际影响与选择

| 范围 | 本站情况与处理 |
| --- | --- |
| Astro Hono/checkOrigin、base 路径边界、Node 图片服务接口 | 这些公告要求相应动态服务路径。本站当前未启用，但本机和将来改部署方式仍需使用修复版本。 |
| Astro/MDX 属性、脚本与样式渲染、Svelte slot 名称 | 构建时渲染内容也可能将危险输入写入 HTML，不能仅因静态部署忽略。更新框架和相应适配器。 |
| AVIF/Sharp | 本机处理图片；恶意 AVIF 风险与处理输入相关。更新 Astro 所用及直接脚本所用 Sharp，原图未重新保存或覆盖。 |
| RSS XML 编码 | 更新 @astrojs/rss，合成输入验证 source.title、enclosure.type 不能插入新 XML 节点。 |
| Vite 开发服务 | 主要影响本机预览/开发服务器，非 Nginx 静态线上运行时。补齐一份间接旧版本，保留同一主版本。 |
| cross-spawn | 当前电脑为 Windows，构建命令可能走 cmd/batch 参数转义路径。采用官方 7.x 修复并实际检查合成参数。 |
| tar | 评估过 7.5.24，但仍有多项 8.x 才修复的告警，且会新增命中的 7.x 回归问题；撤回候选替换，保留原版及全部告警，待单独核对上游消费方与迁移。 |

## 锁定的变更

- Astro 7.0.2 → **7.4.14**。
- @astrojs/svelte 9.0.0 → **9.1.6**。
- @astrojs/markdown-remark 7.2.0 → **7.3.10**；@astrojs/mdx 7.0.0 → **7.0.8**，未跨到 MDX 8。
- @astrojs/rss 4.0.18 → **4.0.20**。
- 直接 Sharp 0.35.2 → **0.35.6**，Astro 的图片处理依赖也随框架更新。
- 仅匹配旧版本的 overrides：cross-spawn@7.0.6 → **7.1.2**，vite@8.1.0 → **8.4.1**。
- 框架自带 Vite、Zod、devalue、编译器等随其依赖范围更新，见锁文件；Cloudflare 适配器与 Wrangler、独立 Waline 服务锁文件保持不变。

安装仍有既有 peer dependency 警告（Starlight/旧 MDX、Expressive Code 对 Astro 主版本声明及语言徽章对 core 的声明）；没有通过忽略配置隐藏。本站当前配置不启用 Starlight，本轮以实际构建与页面回归验证当前用法，不代表全部主题扩展已兼容。切换扩展时需重新验收。

## 审计结果

| 根锁文件 | low | moderate | high | critical | 公告条目 |
| --- | ---: | ---: | ---: | ---: | ---: |
| 修复前 | 22 | 80 | 110 | 4 | 182 |
| 本轮最终 | 17 | 64 | 99 | 1 | 150 |

最终报告 `.artifacts/release/20261207T115947493433Z/report.json`。独立服务仍为 18 条，本轮不改动。以上是 registry audit metadata/条目数，不是可利用漏洞数量；审计继续返回非零。

Astro、@astrojs/svelte、@astrojs/rss、cross-spawn 告警已不再命中。仍有其他独立依赖和可选适配器链的 Sharp 等旧副本，不能把直接 Sharp 更新当成锁文件所有副本已修复。Waline 客户端本地补丁继续生效，但 registry 仍按原版本报告；没有隐藏告警。

## 可重复检查

新增 `pnpm security:build` 并加入 `pnpm release:check`：

- 真实 RSS API 的 source/enclosure XML 注入对照，确认仅一个 item、中文保留。
- Sharp 0.35.6 对合成 8×8 AVIF 编码并解码，不写用户原图。
- Windows cross-spawn 7.1.2 转发带中文、空格、反斜杠、引号和命令符的 batch 参数；完整核对接收参数，确认没有执行 payload。所有合成文件位于系统临时目录下独立文件夹，测试后移除。

同时执行 pnpm frozen-lockfile 重装、留言浏览器安全回归、Astro check、TypeScript、build、公开目录/资源/版本检查。浏览器仅模拟第三方请求，禁止 POST/PUT/DELETE，不真实提交留言或发送邮件。

## 来源

官方 npm 元数据和 GitHub advisory API 原始 JSON 保存于 `.artifacts/build-security/`，包括以下公告：

- https://api.github.com/advisories/GHSA-26w7-cxv4-gfx2
- https://api.github.com/advisories/GHSA-f48w-9m4c-m7f5
- https://api.github.com/advisories/GHSA-mh32-jxcr-mh9f
- https://api.github.com/advisories/GHSA-f4j9-crrj-867q
- https://api.github.com/advisories/GHSA-8j5q-mfj2-5q9q
- https://api.github.com/advisories/GHSA-w3gc-668g-rf8f
- https://api.github.com/advisories/GHSA-rgj7-g3m4-5g8c

## 发布与最终验收

- frozen-lockfile 安装已验证；最终完整发布门禁 `.artifacts/release/20261207T115915563469Z/report.json` 全部通过，含新增 build-security 测试。既有未引用模板 CSS 的 12 处资源引用警告保留，本轮无新增资源错误。
- 电脑 1365×900、手机 390×844 的七个内页通过：无横向溢出、相册预览和原图弹窗开关、锁定相册不渲染明文图片、留言预览安全过滤、站内导航；无页面脚本异常，写请求为零。4K 开屏实测 videoWidth=3840、点击播放、音量 35% 和跳过正常。报告与截图 `.artifacts/build-security/browser-report.json`。
- 服务器 115 个变更文件完成暂存/恢复演练、发布及逐个 SHA256 核对；24 个为 HTML。未上传或重写开屏视频和相册原图，也未删除线上旧资源。
- 线上 15 项检查通过，8 个页面与 dist 逐字节一致；报告 `.artifacts/release/20261207T120437079863Z/report.json`。发布资源的浏览器留言预览另通过 `.artifacts/build-security/live-browser.json`，留言 API 为本地模拟，未真实登录、投稿或发送邮件。
- 站点版本与公告为 v1.0.4。回滚材料 `/var/backups/nanami-site/build-security-20261207T120230Z`。只有在线上文件仍匹配本轮摘要时，才可运行：

```sh
python3 /var/backups/nanami-site/build-security-20261207T120230Z/deploy.py rollback
```

后续发布后不可盲目运行旧回滚脚本。它仅恢复本轮覆盖前的站点文件，不回滚 Waline 数据库。后端沿用上一轮通过的版本与数据。

