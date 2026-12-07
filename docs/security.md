# 依赖安全：当前状态与处理方法

当前核对日期：2026-12-07；线上版本 v1.0.6。本文件是安全状态的唯一维护入口，历史阶段记录从 Git 查询。

## 已修复并验证的范围

| 范围 | 变更 | 验证 |
| --- | --- | --- |
| 网站 RSS 与朋友圈摘要 | sanitize-html 2.17.5 → 2.18.2（其自身 HTML 解析依赖随上游更新） | 中文、正常链接/图片保留，事件/脚本移除；畸形 textarea 和 noscript 输入回归 |
| Svelte 数据序列化链 | 仅 devalue@5.8.1 → 5.9.3；Astro 自己的 6.0.4 保留 | 从 Svelte 实际解析的安装入口测试，小 Buffer 不泄漏 Node 内存池，中文、循环引用、Date/Map 往返正常 |
| 留言后端 Cookie | 仅 tough-cookie@2.5.0 → 4.1.4，跨主版本经过隔离测试 | 特殊域名 null-prototype 存储、序列化恢复，真实 request 回调/重定向/Set-Cookie/后续请求携带 Cookie 兼容 |

根目录 audit 公告条目 149 → 137；metadata low 16 / moderate 56 / high 95 / critical 1。独立留言服务 18 → 17；low 0 / moderate 10 / high 6 / critical 1。计数可能包含路径等重复，不能等同独立漏洞或公网可利用数。命令仍非零，没有忽略公告。

## 实际风险区分与后续顺序

1. **浏览器留言预览/挂件：已做有限本地缓解，尚非官方全量修复。** 保留既有 DOMPurify 及限定入口补丁；再次通过模拟浏览器回归。两条 Waline 公告（含严重级别）仍保留。后续跟踪官方修复，升级前重新核查发布包。
2. **线上留言后端：仍有待修复项。** 根据服务器安装包反向依赖核对，protobufjs 5.0.3 → leancloud-realtime → leancloud-storage → Waline；lodash.set/unset → CloudBase database → node-sdk → Waline；request → akismet → Waline。uuid 也经 LeanCloud 与 request 引入；glob 同时出现在 Protobuf 和 MathJax 链。
3. **存储选择不等于风险消失。** 配置源代码及仅输出布尔存在性的检查显示当前使用 SQLite、未配置 LeanCloud/CloudBase 必需的相关键，但可选服务仍可能在启动时导入模块。未完成对每条漏洞的动态数据流证明，不标为“已排除”。Protobuf 5 → 6/8、lodash 单功能包 → 全量 lodash 的 API 不可假定兼容，未强推替换。
4. **反垃圾实际保留。** AKISMET_KEY 未配置时上游使用默认 key 并启用检查，不能误判未设置 key 就未启用；request 告警继续优先跟进。本轮不关闭反垃圾、不改变审核规则、不发送真实留言/邮件。
5. **本机构建/可选平台工具。** 网站线上由 Nginx 提供 dist 静态文件，没有上传 node_modules 或启用 Cloudflare Worker；很多剩余告警经 Wrangler/Miniflare、图标/压缩/构建工具引入。它们仍影响本机工具或将来切换部署方式，不能全部忽略。后续按工具输入来源和兼容更新逐组处理。
6. **还需单独评估的渲染组件。** KaTeX 的 trust/prototype 前置条件、Satori SVG 转义、Vue server-renderer 等仍在公告索引中。没有在本轮顺带跨版本升级，不把“页面正常”视为所有渲染漏洞已修复。

## 回归、发布与保护措施

完整门禁 `.artifacts/release/20261207T122606673497Z/report.json` 通过，1226 文件 / 259217350 字节；电脑/手机 7 内页、相册、留言预览、站内导航、默认 4K 开屏/音量/跳过回归通过。既有 12 条未链接 CSS 资源警告保留。冻结安装和 Waline 模拟浏览器安全回归通过，无真实留言或邮件。

后端阶段 `/var/backups/nanami-waline/deps-20261207T122542Z`：标准备份、独立网络/mount/PID 空间、SQLite 副本、SMTP 禁用；9 项服务验收和 9 项依赖测试通过。补齐并验证 23098 个候选文件摘要后，切换成功，数据库摘要未变。旧程序 `/opt/nanami-waline-rollback-20261207T122542Z` 保留。

首次切换因缺少候选摘要记录，在停服务前被门禁拦截；补齐摘要后重新隔离验证，未绕过检查。已补充可复用 `scripts/waline/stage-candidate.py`，在验收前生成摘要并在验收后核对，防止后续遗漏。该脚本只准备候选，发布仍需调用 promote-candidate.py；不允许直接跳过隔离验收。

后端回滚需当前文件仍匹配：`python3 /var/backups/nanami-waline/deps-20261207T122542Z/promote-candidate.py /var/backups/nanami-waline/deps-20261207T122542Z --rollback`。沿用有摘要检查的发布工具，未恢复/覆盖留言数据库。

前端已发布 v1.0.6：51 个变化文件，压缩包 3426106 字节。旧文件备份 `/var/backups/nanami-site/build-security-followup-20261207T123026Z`；逐文件摘要、私有暂存和回滚演练通过，没有重传原图/视频或删除线上文件。公网 `.artifacts/release/20261207T123234461307Z/report.json` 的 15 项检查通过，8 页匹配当前构建、视频 Range 206、状态/留言只读接口正常，4 项私有路径探测返回 404。

发布资源的额外浏览器验收 `.artifacts/security-followup/live-browser.log` 通过：加载实际线上留言组件及其预览过滤，API 本地模拟，禁止真实写入。模拟测试不代表真实留言提交/邮件投递验收。

后端已重新生成覆盖新版本的标准日备份，清理本次隔离数据库副本与 pnpm 下载暂存，保留服务回滚目录和验收证据。前端回滚要求当前线上仍匹配本次发布，可执行 `python3 /var/backups/nanami-site/build-security-followup-20261207T123026Z/deploy.py rollback`。

## 来源

核对 npm registry 的实际发布元数据与 GitHub Advisory API，原始 JSON 保存在 `.artifacts/security-followup/`。重点公告：

- tough-cookie：GHSA-72xf-g2v4-qvf3。
- sanitize-html：GHSA-x3q4-9hxx-gx8m、GHSA-cv27-6wvh-8x7j、GHSA-jxwj-j7wr-gfrw、GHSA-g8qq-57p8-ggw5。
- devalue 内存池：GHSA-j22f-vq7h-c4qm；同时由审计对比确认原 5.8.1 的其余 7 条匹配不再出现。
- Protobuf 与 lodash 后续：GHSA-xq3m-2v4x-88gg、GHSA-f23m-r3pf-42rh。公告版本匹配不代替实际调用路径评估。

### 网站项目剩余告警索引

| 包名 | 公告条目 | 级别 | 状态 |
| --- | ---: | --- | --- |
| `@babel/core` | 1 | low | 待逐条评估调用路径与兼容修复 |
| `@babel/plugin-transform-modules-systemjs` | 1 | high | 待逐条评估调用路径与兼容修复 |
| `@isaacs/brace-expansion` | 1 | high | 待逐条评估调用路径与兼容修复 |
| `@vue/server-renderer` | 1 | high | 待逐条评估调用路径与兼容修复 |
| `@waline/client` | 2 | critical/high | 本站默认 ESM 入口已有本地补丁；审计保留，其他入口未覆盖 |
| `baseline-browser-mapping` | 1 | moderate | 待逐条评估调用路径与兼容修复 |
| `brace-expansion` | 14 | high/moderate | 待逐条评估调用路径与兼容修复 |
| `browserslist` | 2 | high | 待逐条评估调用路径与兼容修复 |
| `colord` | 1 | moderate | 待逐条评估调用路径与兼容修复 |
| `extract-zip` | 2 | high | 待逐条评估调用路径与兼容修复 |
| `fast-uri` | 12 | high/low/moderate | 待逐条评估调用路径与兼容修复 |
| `fflate` | 1 | moderate | 待逐条评估调用路径与兼容修复 |
| `glob` | 2 | moderate | 待逐条评估调用路径与兼容修复 |
| `js-yaml` | 3 | high | 待逐条评估调用路径与兼容修复 |
| `katex` | 1 | low | 待逐条评估调用路径与兼容修复 |
| `minimatch` | 14 | high/moderate | 待逐条评估调用路径与兼容修复 |
| `nanoid` | 2 | high | 待逐条评估调用路径与兼容修复 |
| `postcss` | 2 | high/moderate | 待逐条评估调用路径与兼容修复 |
| `postcss-selector-parser` | 4 | low/moderate | 待逐条评估调用路径与兼容修复 |
| `satori` | 1 | moderate | 待逐条评估调用路径与兼容修复 |
| `serialize-javascript` | 2 | high/low | 待逐条评估调用路径与兼容修复 |
| `sharp` | 3 | high | 待逐条评估调用路径与兼容修复 |
| `smol-toml` | 2 | high/moderate | 待逐条评估调用路径与兼容修复 |
| `source-map-js` | 1 | high | 待逐条评估调用路径与兼容修复 |
| `svgo` | 6 | high/moderate | 待逐条评估调用路径与兼容修复 |
| `tar` | 20 | high/moderate | 待逐条评估调用路径与兼容修复 |
| `terser` | 1 | moderate | 待逐条评估调用路径与兼容修复 |
| `undici` | 30 | high/low/moderate | 待逐条评估调用路径与兼容修复 |
| `ws` | 2 | high | 待逐条评估调用路径与兼容修复 |
| `yaml` | 1 | moderate | 待逐条评估调用路径与兼容修复 |
| `zod` | 1 | high | 待逐条评估调用路径与兼容修复 |

### 留言服务剩余告警索引

| 包名 | 公告条目 | 级别 | 状态 |
| --- | ---: | --- | --- |
| `glob` | 1 | moderate | 涉及反垃圾/云存储/数学处理链；继续保留告警 |
| `lodash.set` | 1 | high | 旧云存储链保留；当前选择 SQLite 不等于已修复或证明不可达 |
| `lodash.unset` | 2 | moderate | 旧云存储链保留；当前选择 SQLite 不等于已修复或证明不可达 |
| `protobufjs` | 11 | critical/high/moderate | 旧云存储链保留；当前选择 SQLite 不等于已修复或证明不可达 |
| `request` | 1 | moderate | 涉及反垃圾/云存储/数学处理链；继续保留告警 |
| `uuid` | 1 | moderate | 涉及反垃圾/云存储/数学处理链；继续保留告警 |

完整公告 URL、版本与依赖路径见本机 `.artifacts/security-followup/root-audit.json` 和 `backend-audit.json`，不将这些本机证据发布到网站。


## 留言客户端本地补丁的边界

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


## 维护约定

新增安全修复直接更新本页的当前状态、验证方法和回滚位置，不再另建按版本命名的安全文档。原始本机证据在 `.artifacts`，并非恢复输入；必要工具应放 `scripts`，不得依赖 `.artifacts` 下的旧上传脚本。审计告警保留，不以清零为目标。
