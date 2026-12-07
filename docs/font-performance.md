# 当前字体实现（2026-12-07 核对）

历史文档描述的是 10 月撤回方案，已不适用于当前本站 v1.0.2。当前入口为 `src/components/features/FontSetup.astro`，构建入口为 package.json。

`FontSetup.astro` 引入文楷字体包 CSS，保留原字体与文楷偏好切换。关于页与相册入口存在字体延后启用处理，以源码中的 `deferredWenkaiPaths` 为准；没有独立的 `font-navigation.ts`。

生产构建依次执行 `scripts/subset-fonts.ts` 和 `scripts/optimize-wenkai-fonts.ts`。后者收集静态页面、内联脚本和客户端脚本中的字符，为匹配的文楷 Unicode 分片生成 WOFF2 子集，将原分片剩余字符保留为回退，供新留言等动态内容使用。它重写并给 CSS 加内容摘要，同时替换产物中的旧 CSS 引用。

因此生产 dist 与直接 dev 的请求数量可能不同。不能只测试 dev 就宣布生产字体正常。使用 `pnpm release:check` 构建并检查 HTML/CSS 资源引用，再在生产预览核对字体切换、首屏、切页与动态文字。检查不会自动证明字体视觉和动画流畅性，人工项目见 `docs/release-regression.md`。

之前的下载量对比仅代表相同页面和条件下的历史测量；不作为当前访问速度保证。原始报告保存在 `.artifacts/performance`。本轮只同步说明，没有再次修改字体加载行为。
