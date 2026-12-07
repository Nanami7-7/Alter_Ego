# 维护文档入口

此目录每个主题只维护一份现行说明。先按问题选入口，不把旧报告当成当前配置。

| 主题 | 唯一入口 |
| --- | --- |
| 当前计划和暂缓验收 | [待办](site-todo.md) |
| 检查、发布与回滚流程 | [日常维护](maintenance.md) |
| 备份位置、保留与恢复 | [备份与恢复](backup-recovery.md) |
| 当前依赖告警与安全补丁 | [依赖安全](security.md) |
| 临时文件与部署材料清理 | [清理规则](housekeeping.md) |
| 每次发布验证哪些功能 | [回归表](release-regression.md) |
| 版本号与公告规则 | [版本规则](versioning.md) |
| 相册导入、预览和加密 | [相册](gallery-setup.md) |
| 留言服务与后台访问 | [留言](waline-setup.md) |
| 状态采集与接口 | [服务器状态](server-status.md) |
| 字体构建 | [字体](font-performance.md) |
| 主题配置 | [主题](site-themes.md) |

配置值以 `src/config/`、锁文件和服务器实际配置为准；本页提供入口，不复制配置。网站发布历史在 `src/data/blog-changelog.ts`；代码与旧文档历史在 Git。`.artifacts` 仅是本机临时证据，不是文档或可复用脚本的正式来源。
