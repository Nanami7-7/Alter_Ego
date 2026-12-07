# Waline 客户端安全补丁（v1.0.3）

2026-12-07 核对了已安装的 `@waline/client 3.15.2`、npm 返回的 `3.16.3` 发布包及 GitHub 公告。3.16.3 发布包的默认入口仍将 marked 渲染结果直接交给编辑预览，不能仅靠提升版本号宣称修复。本站保留原兼容版本，使用 pnpm 的受版本约束补丁。

## 修复范围

`patches/@waline__client@3.15.2.patch` 修改本站使用的默认 ESM 入口 `dist/slim.js`，新增同包的 `security.js`。通过 packageExtensions 为这个具体包补充 DOMPurify 3.5.1，patch 与依赖关系记录在 pnpm-lock.yaml。

- Markdown/编辑预览：在标记解析、表情和高亮之后，插入 DOM 之前执行 DOMPurify；明确禁止表单、输入、style、iframe/object/embed 和 autoplay/style 属性。包括管理员点击编辑后、尚未展开预览时自动渲染 `orig` 的路径。
- UserList：昵称、标签、等级与链接文字通过 textContent/DOM 属性写入，链接只允许 HTTP(S)，图片只允许 HTTP(S) 或有限的栅格图片 data URL。
- RecentComments：元数据通过文字节点写入，URL 限定 HTTP(S)，评论 HTML 经同一过滤器。

本站当前没有启用 Waline 的 UserList/RecentComments 导出挂件；analytics 等区域使用自有实现。补丁同时覆盖默认入口里的这些导出，降低后续误启用风险。

**范围限制：补丁未覆盖 `@waline/client/full`、`component` 或 UMD 文件。** `pnpm security:verify` 会阻止源码新增这些未经审核入口，并确认当前实际安装的默认入口仍含保护。默认入口原 sourcemap 的定位已停用，避免拿未补丁的映射调试补丁代码。源码升级或更换入口时必须重新评估，不能沿用本轮通过结论。

服务端过滤与审核继续保留；本轮不更改 Waline 服务、管理员权限、SMTP、数据库，也不构成对所有 XSS 或所有依赖告警的安全保证。

## 可重现检查

1. `pnpm install --frozen-lockfile`：已实际验证补丁和 DOMPurify 依赖可重新安装。
2. `pnpm security:verify`：无需浏览器；确认具体版本、默认入口保护和本站 import 范围，已接入完整发布门禁及 CI。
3. `pnpm security:waline`：需要可导入的 Playwright 和 Chromium。可通过 `PLAYWRIGHT_MODULE` 指定其入口文件，通过 `BROWSER_EXECUTABLE` 指定浏览器。工具自行在 127.0.0.1 临时端口启动测试页，阻止所有外部请求，仅使用模拟管理员和留言。
4. `pnpm security:waline --vulnerable-control`：只在本地临时 bundle 中关闭预览过滤，要求同一 payload 能触发本地标记；不修改安装包或生产文件。

正常回归覆盖管理员点击编辑的隐藏预览、HTML 事件及危险链接、普通 Markdown/中文/安全链接/表情、挂件字段及只读请求约束。没有点击提交/删除/审核按钮，没有真实账号与通知邮件。对照测试实际触发了本地标记；打补丁的版本不触发。证据位于 `.artifacts/waline-security/regression/` 与 `vulnerable-control/`。

## 审计与发布记录

registry audit 根据原始版本匹配公告，不识别本地补丁。因此 audit 仍报告这两条 Waline 告警，未设置忽略或降低严重级别；后续官方修复发布后应以经过复测的官方版本替代补丁。其他依赖告警也继续保留，见 `docs/dependency-review.md`。

本轮完整发布检查通过：`.artifacts/release/20261207T111635231081Z/report.json`。没有改动开屏源文件或公开插画原图。

服务器发布备份位于 `/var/backups/nanami-site/waline-security-20261207T111855Z`；上线前比对原文件摘要，在私有目录做暂存与恢复演练，59 个变更文件的摘要发布后全部匹配。先安装资源，再切换 HTML，首页最后切换；旧资源与配置保留。

如需回滚，先确认线上未被后续发布改变，再运行该备份目录下 `python3 deploy.py rollback`；它恢复本轮覆盖前的旧文件并保留未使用的新资源，不回滚留言数据库。后续有新发布时不可盲目运行旧回滚脚本。

公告与发布包来源：

- https://github.com/advisories/GHSA-crj3-q72p-ggqm
- https://github.com/advisories/GHSA-7w94-hxwm-gg99
- https://registry.npmjs.org/@waline/client/-/client-3.16.3.tgz
- https://github.com/cure53/DOMPurify


发布后 `pnpm release:online --base http://121.37.223.223 --match-build` 的 15 项检查全部通过，8 个路由逐字节匹配本次 dist。报告：`.artifacts/release/20261207T112147414116Z/report.json`。

额外浏览器验收从线上取回实际页面及打包资源，映射到本机 HTTP origin（避开当前 Edge 对公网 IP 的自动 HTTPS 升级），只将留言 API 替换为本地模拟数据；实际组件初始化和预览过滤通过，全部写请求被禁止。该测试不代表真实登录、留言提交和邮件投递验收。报告和截图：`.artifacts/waline-security/live-browser.json`、`live-guestbook.png`。
