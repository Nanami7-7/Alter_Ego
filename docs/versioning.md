# 版本号与发布记录

## 个人站点版本

本站独立维护版本号，显示配置为 `src/config/siteConfig.ts` 的 `blogVersion`。当前版本为 **Nanami v1.0.7**，站点名称仍为「Alter Ego」。

采用 `MAJOR.MINOR.PATCH`：大范围架构或不兼容变更升主版本；一组新功能升次版本；修复、性能与兼容维护升补丁版本。文案和小内容调整可仅追加日志，不必每次升版本。

每轮优化完成后：

1. 核对改动和待办，执行 `pnpm check`、`pnpm type-check`、`pnpm build`，检查实际页面与部署结果。
2. 按需调整 `blogVersion`，在 `src/data/blog-changelog.ts` 添加日期、版本、说明及真实完成的事项。
3. 本站记录显示于 `/blog-changelog/`，可从「关于 → 博客日志」及关于页进入。独立工具公告继续使用 `/changelog/`。
4. 审核并提交相关源文件与文档，使用 Conventional Commits；推送到自己的 origin。不得提交环境变量、相册私有输入、视频母版或部署状态。
5. 部署时保留可回滚备份，资产先上架、HTML 后切换；线上验证通过后再宣布完成。

同一组改动作为一个版本发布。已发布记录保留原编号，日志如实区分已完成事项与后续验收；不将待测试的邮件投递、备案或 HTTPS 写成已完成。

## 上游主题版本

`package.json.version` 与 `siteConfig.themeVersion` 标识上游 Aemeath 主题版本，当前为 **4.3.0 / V4.3.0**。只有实际升级主题基线时才一起调整，个人站点优化不冒充上游主题发布。

上游历史的 V4.2.0、V4.2.1 等编号继续保留，不随个人站点版本重新编号。

## 统一检查入口

完整发布前运行 `pnpm release:check`，部署同一构建后运行 `pnpm release:online --base <实际站点源地址> --match-build`。发布、回滚、依赖维护见 [维护流程](maintenance.md)，人工交互覆盖见 [回归表](release-regression.md)。纯工具与文档维护可保留当前网站版本，通过 Git 提交和维护文档记录；没有上架的改动不写成线上已完成。
