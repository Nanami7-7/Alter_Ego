# Alter Ego

Nanami 的个人网站，记录学习笔记、动手项目与日常。基于 [Aemeath](https://github.com/Jarvis0227/Aemeath) 主题，使用 Astro、Svelte 和 TypeScript 构建。

[English](README.en.md) · [维护文档](docs/README.md) · [问题反馈](https://github.com/Nanami7-7/Alter_Ego/issues)

## 功能

- 首页个性化卡片、桌面与手机壁纸轮换、主题和外观设置。
- 4K 枝桠与花瓣开屏，搭配四种角色素材。支持随机或指定角色、声音选择、音量调整与跳过，可在设置中关闭。
- 首页资源优先准备，选择观看后下载动画并显示进度，下载完成后播放。关闭开屏或直接进入时跳过动画下载。
- 文章、分类、标签、归档、Pagefind 搜索与 RSS。
- 公开插画相册，预览图按需加载，点击查看完整图片。隐藏相册采用客户端加密。
- Waline 留言、Umami 统计、服务器状态、实用链接和朋友圈订阅入口。
- 图片预览与字体子集构建、发布检查，以及备份恢复工具。

具体配置、验收状态与暂缓事项见 [维护文档](docs/README.md) 和 [待办清单](docs/site-todo.md)。站点版本见 `src/config/siteConfig.ts`，更新记录见 `src/data/blog-changelog.ts`。`package.json` 的版本对应上游主题版本。

## 本地运行

需要 Node.js 22.23.4 或更高版本、pnpm 9.14.4。发布检查和备份工具还需要 Python 3.11+。本机已验证的运行环境见 [日常维护](docs/maintenance.md)。

```sh
git clone https://github.com/Nanami7-7/Alter_Ego.git
cd Alter_Ego
corepack enable
pnpm install --frozen-lockfile
pnpm dev
```

启动或构建前，在本地 `.env.local` 中设置自己的 `GALLERY_PRIVATE_PASSWORD`，设置方式见 [相册说明](docs/gallery-setup.md)。CI 每次生成临时测试密码。

访问终端输出的本地地址。检查生产构建可运行 `pnpm build` 后执行 `pnpm preview`。

## 个性化配置

| 内容 | 入口 |
| --- | --- |
| 网站名称、简介、域名与版本 | `src/config/siteConfig.ts` |
| 账单公开汇总 | `src/data/billsSummary.json`。默认显示虚构示例，发布前只填入你愿意公开的数字。`demoMode` 标记示例，`templateMode` 显示空状态。 |
| 其他主题与组件配置 | `src/config/` 与 [配置说明](src/config/README.md) |
| 文章 | `src/content/` |
| 公开插画 | `public/gallery/illustrations/` |
| 公开与隐藏相册管理 | [相册说明](docs/gallery-setup.md) |
| 开屏实现与素材构建 | `src/components/features/HomePortfolioIntro.astro`、`src/scripts/home-petal-animation.js`、`scripts/media/` |
| 维护、部署、备份与安全 | [维护文档入口](docs/README.md) |

克隆后请配置自己的身份信息、域名和第三方服务。隐藏相册输入、视频母版、生产凭据及备份保存在仓库之外，复现对应资源需要自行准备素材。

## 检查与发布

```sh
pnpm check
pnpm type-check
pnpm build
pnpm release:assets
```

`pnpm release:check` 执行完整本地发布检查。GitHub Actions 在 `main` 推送与拉取请求时执行检查和构建，工作流也支持手动运行。代码风格检查保留为手动工作流，当前全量检查仍有历史问题待整理。生产发布步骤与回滚方式见 [日常维护](docs/maintenance.md)。

留言服务单独部署。服务器配置、密钥与数据库通过运行环境管理。依赖告警和本地安全补丁的当前状态见 [依赖安全](docs/security.md)。

## 仓库结构

```text
src/          页面、组件、配置、样式与文章
public/       公开静态文件
scripts/      构建、发布检查、素材处理与运维工具
docs/         现行维护说明
.github/      CI、依赖更新与反馈模板
```

本地 `dist/`、`.artifacts/`、缓存和私有输入由 `.gitignore` 管理。完整网站备份、隐藏相册材料及恢复密钥请按 [备份与恢复说明](docs/backup-recovery.md) 单独保存。

## 来源与许可

基于 [Jarvis0227/Aemeath](https://github.com/Jarvis0227/Aemeath) 个性化开发，保留上游及其依赖项目的版权信息。代码许可见 [LICENSE](LICENSE)。插画、角色视频、字体等素材分别遵循其原作者的权利与许可，使用前请核对相应授权。
