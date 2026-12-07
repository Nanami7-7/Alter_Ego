# Waline 后端依赖修复（2026-12-07）

本轮范围为独立的 `scripts/waline/` 与服务器 `/opt/nanami-waline`，前端版本保留 v1.0.3。本轮未修改开屏、相册原图、站名、审核规则或 SMTP 配置。真实留言提交、回复与收信仍待用户验收。

## 版本与限定替换

核对 npm registry 与线上安装后，`@waline/vercel 1.43.9`、`@waline/admin 0.36.2` 仍为此次查询的正式版本。固定直接依赖，在独立服务的 package.json 加入只匹配旧版本的 pnpm overrides；锁文件仅变更相关依赖关系：

| 依赖 | 原版本 | 本轮版本 | 现有使用方 |
| --- | --- | --- | --- |
| axios | 0.27.2 | 0.36.0 | @cloudbase/node-sdk 3.18.8 |
| form-data | 2.3.3 | 2.5.6 | request 2.88.2（Akismet 间接依赖） |
| qs | 6.5.5 | 6.17.1 | request 2.88.2 |

Axios 使用其 0.x 维护分支，未跨到 1.x；0.x 的升级仍需要兼容验证。form-data 使用官方 2.x 修复版本；qs 保持 6.x。本站实际使用 SQLite，隔离验证不调用 CloudBase、Akismet 等外部服务，因此不构成这些云服务的完整功能验收。

## 审计对比

原始报告：`.artifacts/release/20261207T111821613882Z/waline-audit.log`。本轮报告：`.artifacts/waline-backend/audit-after.json`。

| 服务端范围 | low | moderate | high | critical | 公告条目 |
| --- | ---: | ---: | ---: | ---: | ---: |
| 原锁文件 | 1 | 26 | 17 | 2 | 46 |
| 本轮锁文件 | 0 | 11 | 6 | 1 | 18 |

这些是 pnpm audit 的 metadata 和公告记录数，不是线上可利用漏洞的计数。审计仍非零，未忽略任何告警。根目录网站依赖的审计结果不受本轮变更影响。

剩余条目涉及 protobufjs 5、request、tough-cookie 2、uuid 3、lodash.set、lodash.unset、glob 7。Protobuf 在 LeanCloud 实时依赖链中；lodash.set/unset 位于 CloudBase 数据库依赖链；request 来自 Akismet。不能将目前使用 SQLite 当成这些依赖已修复或证明所有路径不可达，也不能直接强推 Protobuf 6/8、tough-cookie 4/6、glob 15。

## 隔离验收工具

`scripts/waline/verify-isolated.py` 要求在私有 mount/network/PID namespaces 内运行，否则拒绝执行。父进程应准备独立候选目录和 SQLite 在线备份副本；脚本将该副本挂载到命名空间内的 `/var/lib/nanami-waline`，只启用本机回环网络，去除 SMTP/MAIL 环境变量，以现有服务账号启动候选。

`scripts/waline/dependency-regression.cjs` 在该网络命名空间中验证锁定版本、中文查询解析、原型污染保护、表单字段/文件名换行注入、Axios 实例与拦截器、GET/重定向/JSON POST/流式 multipart/取消请求，以及 CloudBase 消费方可加载。HTTP 请求只到本地临时测试端口，不提交网站留言。

随后检查评论 API、新旧路由、后台 `/ui` 入口、公开贡献榜字段范围与匿名账号详情权限、SQLite 完整性与数据摘要、原有管理后台提示补丁。测试不会登录真实管理员，也不会提交或审核线上留言。

安装使用 Node v26.14.0 与 pnpm 9.14.4、`--prod --frozen-lockfile --ignore-scripts`；当前 better-sqlite3 的 Linux 预编译模块随发布包提供，其实际可用性由数据库/API 回归验证。

## 公告与发布来源

通过官方 GitHub advisory API 与 npm registry 查询，原始 JSON 保存在 `.artifacts/waline-backend/`：

- https://api.github.com/advisories/GHSA-fjxv-7rqg-78g4
- https://api.github.com/advisories/GHSA-hmw2-7cc7-3qxx
- https://api.github.com/advisories/GHSA-4mjr-xmp4-gh2g
- https://api.github.com/advisories/GHSA-9fr6-4gfg-395g
- https://registry.npmjs.org/axios
- https://registry.npmjs.org/form-data
- https://registry.npmjs.org/qs

## 上线与回滚记录

已于 2026-12-07 部署到服务器。阶段目录 `/var/backups/nanami-waline/deps-20261207T113621Z` 保存上线前日备份结果、私有环境/单元副本、阶段摘要、隔离验收与发布结果；旧程序保留在 `/opt/nanami-waline-rollback-20261207T113621Z`。

隔离回归 9 项、依赖细项 7 项通过。首次测试脚本对后台根路径和用户榜单权限的假设不正确：实际后台入口为 `/ui`，匿名 `/api/user` 是公开贡献榜；核对现有服务与源码后修正测试，明确验证贡献榜只含公开字段，按邮箱查询账号详情仍被拒绝。没有将失败检查跳过或改成无条件通过。

发布使用 `scripts/waline/promote-candidate.py`。它要求成功隔离报告与候选关键文件摘要，拒绝生产代码已变化的情况，以进程锁串行化操作；停止服务后换入独立候选目录，启动失败时自动恢复旧代码。数据库与环境配置不参与替换。数据库前后逻辑摘要相同，已有 1 条留言、1 位管理员保留，当前历史留言可读取；直接在宿主机调用隔离测试会被拒绝。

公网报告 `.artifacts/release/20261207T114334651643Z/report.json` 的 15 项检查通过，8 个页面仍与既有 dist 一致，4K 资源支持范围请求、隐藏相册测试原图与私有配置直链仍不可取。此次没有改动前端资源，因此保留前台版本 v1.0.3，未新增网站内容公告或触发前端重建。

本轮复审 `.artifacts/release/20261207T114357845394Z/report.json`：网站依赖告警维持原计数，独立服务降至本页所列 18 条；命令继续返回非零。不要把这一轮描述为全部漏洞已修复。

如需回滚，先确认该目录仍对应当前后端部署，再通过 SSH 执行：

```sh
python3 /var/backups/nanami-waline/deps-20261207T113621Z/promote-candidate.py /var/backups/nanami-waline/deps-20261207T113621Z --rollback
```

回滚脚本会验证当前程序、旧程序摘要和路径，再切回旧代码；后续有其他部署时会拒绝不匹配的程序。它不会将留言数据库恢复到旧时间点。已检查和保留回滚材料，本轮未额外进行一次生产回滚往返。

保留旧程序用于本轮回滚；验收后已删除隔离测试数据库副本与 pnpm 下载/解包暂存，重新生成了覆盖新锁文件的标准日备份；清理本轮回滚材料前先确认异地备份和下一次部署的回滚能力。



## 后续 Cookie 修复

2026-12-07：tough-cookie 2.5.0 → 4.1.4 通过独立隔离回归并上线，服务告警从 18 降至 17。新备份为 `/var/backups/nanami-waline/deps-20261207T122542Z`，旧回滚命令不应继续用于当前版本。新回滚方法与剩余依赖路径见 [安全后续记录](security-followup.md)。
