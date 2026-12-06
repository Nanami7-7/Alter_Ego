# 相册配置

- 相册入口：`/gallery/`。
- 插画：`public/gallery/illustrations/`，页面为 `/gallery/illustrations/`。
- 隐藏相册：`public/gallery/private/`，页面为 `/gallery/private/`。相册卡片可见，内容需要密码。
- 名称、描述和标签：`src/config/galleryConfig.ts`。
- 密码：项目根目录 `.env.local` 中的 `GALLERY_PRIVATE_PASSWORD`；修改后重启开发服务或重新构建。此文件已被 Git 忽略，构建环境缺少密码时会停止生成，而不会开放隐藏相册。
- 支持 JPG、PNG、WebP、AVIF 和 GIF；公开相册会自动使用 `cover.*` 或第一张图片作为封面。隐藏相册不会自动公开照片封面；如需封面，可通过 `cover` 指定一张允许公开的图片。

当前沿用主题的静态页面密码保护：页面内容需解密，`public/` 下的图片仍然可以通过直链访问。这个入口适合一般访问限制，不等同于服务器端的私有图片存储。线上密码解密需要 HTTPS（localhost 本地预览可用）。
