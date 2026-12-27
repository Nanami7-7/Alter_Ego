# 相册配置

相册入口为 `/gallery/`，名称、描述、标签和公开封面在 `src/config/galleryConfig.ts` 中设置。

## 公开插画

把图片放进 `public/gallery/illustrations/`。支持 JPG、PNG、WebP、AVIF 和 GIF，重新构建并部署后出现在 `/gallery/illustrations/`。

列表按需加载预览图。点开后先显示预览图，随后显示插画目录中对应的完整图片。下载时显示进度，切图或关闭时取消未完成的请求。当前图片加载完成并停留 1.5 秒后，可低优先级预取下一张不超过 1 MiB 的图片。省流量、慢速网络和后台标签页会暂停预取。线上图片缓存有效期为 30 天，替换同名文件后构建会更新缓存版本。新增或更换图片后需要重新构建并部署。封面优先使用配置的 `cover`，否则使用 `cover.*` 或第一张图片。

改名或移除图片后重新构建，相册会按目录更新，构建会清理未被任何当前图片使用的自动生成预览。若改动了指定封面或壁纸，同时更新 `src/config/galleryConfig.ts`、`src/config/backgroundWallpaper.ts` 或 `src/config/mobileIllustrationFiles.ts` 中对应的文件名。增量部署时也需要同步移除服务器上的旧文件，旧直链才会失效。

## 时钟卡片与壁纸

时钟卡片从公开插画已有的 WebP 缩略图中随机选一张适合 16:9 横框的图片（任一方向裁切不超过 3%），卡片接近视野时加载。相册、时钟卡片和外观设置中的壁纸列表共用 `public/assets/previews/` 下自动生成的预览图。高清壁纸直接读取 `public/gallery/illustrations/`。桌面和手机的壁纸轮播顺序分别由 `src/config/backgroundWallpaper.ts` 和 `src/config/mobileIllustrationFiles.ts` 设置，国庆主题也从公开插画中选图。

## 隐藏相册

隐藏相册页面是 `/gallery/private/`。**不要把隐藏照片放进 public。** `public/gallery/private/` 只允许保留普通空占位文件 `.gitkeep`；误放文件会阻止开发服务、预览生成和构建。

1. 在项目根目录 `.env.local` 中设置 `GALLERY_PRIVATE_PASSWORD`。不要提交这个文件或公开密码。
2. 从项目根目录运行：

```powershell
pnpm gallery:private "C:\Images\新照片.png"
```

导入命令目前仅接受 PNG，按原始字节加密写入 `private-gallery/private/新照片.png.enc`，不会修改原图或输出明文副本。目标已有同名文件时会拒绝覆盖；请重命名新文件后导入。其他格式请先另存为 PNG。

3. 运行 `pnpm build` 并将这次构建部署到服务器。仅向本地目录添加图片不会自动上传。
4. 在无痕窗口打开隐藏相册，确认未解锁时不可见，错误密码被拒绝，正确密码能显示图片。

已导入的图片可以在 `private-gallery/private/` 中改名，保留 `.png.enc` 后缀即可。要从相册移除，先把对应的加密文件移到该目录之外，再重新构建并部署。

构建会从 `private-gallery/private/` 读取加密 PNG，解密后嵌入相册内容，再将整段内容加密写入页面。构建输出不应包含独立的隐藏原图、预览或 `.png.enc` 文件；隐藏相册也不会自动公开照片封面。需要封面时，只能指定一张允许公开的图片。

`private-gallery/` 与 `.env.local` 均被 Git 忽略，需要站主自行妥善备份。换密码时，要用新密码重新导入本地保存的原图，再重新构建；只改环境变量无法解密旧的加密输入。

## 保护范围与验收

这是静态页面的客户端加密。未解锁时可下载到密文，但不能从公开原图地址直接取到照片；它不提供服务器登录鉴权或下载次数控制。短数字密码仍有被离线猜中的风险。

HTTPS 下优先使用浏览器 Web Crypto；公网 HTTP 下使用独立 Worker 解密兼容方案。正式域名具备条件后应启用 HTTPS。密码仅缓存在当前标签页的 sessionStorage，关闭标签页后需重新输入。

每次发布后检查隐藏相册解锁、错误密码，以及历史原图和缩略图直链返回 404。保留一份图片与输入文件的本地备份，勿将隐藏图片用于公开封面。
