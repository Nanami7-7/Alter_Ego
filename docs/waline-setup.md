# Nanami 留言板（Waline）

已将网站现有的 Waline 前端接到云服务器上的真实后端。留言保存在独立的 SQLite 数据库，不会因为重新上传 `dist` 丢失。

## 日常使用

- 留言板：`https://nanami7-7.cn/guestbook/`。
- 访客填写昵称、邮箱即可留言，不要求注册；邮箱不向访客公开。
- 匿名留言默认进入待审核，管理员通过后才公开显示。
- 管理员可以回复、审核和删除留言。SMTP 需按下文单独配置；尚未接入第三方社交登录和 AI 回复。
- 正式站按 `siteConfig.site_url` 的来源（协议、主机和端口）识别，使用同源 `/waline`。

## 本地与隔离预览

`pnpm dev`、本地 `pnpm preview`、局域网和 SSH 转发预览默认使用只读示例。留言区、友链申请与两种最新评论入口共用同一判断，不初始化真实客户端。开发页可切换访客、待审作者、管理员三个**示例视角**，只影响页面里的合成数据，不赋予账号权限。正式构建不提供切换器。

需要联调时，只在本机开发进程明确设置 `PUBLIC_WALINE_PREVIEW_URL`（例如隔离测试库 `http://127.0.0.1:8360`）再启动 `pnpm dev`。只接受本机 HTTP 或 HTTPS 完整服务地址，不填密钥。开启后表单会连接所填服务，勿指向生产库做写入测试。删除变量并重启即可恢复隔离；生产构建忽略该变量。

## 管理后台

可通过 SSH 隧道管理，避免把登录密码经过公网 HTTP 传输。

1. 在本机 PowerShell 执行（保持窗口开启）：

   ```powershell
   ssh.exe -N -o ExitOnForwardFailure=yes -L 127.0.0.1:8880:127.0.0.1:8361 hw
   ```

2. 浏览器打开 `http://127.0.0.1:8880/waline/ui`。
3. 本机 `.artifacts/waline/admin-access.txt` 保存了初始登录信息；服务端另存于 `/root/nanami-waline-admin.json`。不要上传或提交这些文件。
4. `admin@nanami7-7.cn` 目前只是初始登录标识，不表示已经创建这个邮箱。请先保存密码，再在后台个人设置里改为自己的真实邮箱并设置新密码。SMTP 登录已单独验证，但真实收信仍待测试，暂不能依赖邮件找回密码。
5. 进入评论管理，选择待审核留言，通过或回复。
6. 使用完毕，在 PowerShell 按 `Ctrl+C` 关闭隧道。

`8361` 仅监听服务器回环地址，`8360` 后端也仅监听回环地址，无需在云安全组开放它们。公开 `/waline/ui` 仍是同一个后台，可通过正式 HTTPS 域名使用。

## 个性化配置在哪里

| 内容 | 文件／位置 | 当前值 |
| --- | --- | --- |
| 评论开关 | `src/config/commentConfig.ts` → `type` | `waline` |
| 后端地址 | 同文件 → `waline.serverURL` | 本地默认示例；仅正式站 `/waline` |
| 必填字段 | 同文件 → `waline.requiredMeta` | 昵称、邮箱 |
| 表情列表 | 同文件 → `waline.emoji` | 原有微博、哔哩哔哩、Bmoji |
| 留言板说明 | `src/content/spec/guestbook.md` | 已开放留言及审核提示 |
| 站长用户 ID | `src/config/serviceConfig.ts` → `ownerWalineUserIds` | `[1]`，来自实际初始化账户 |
| 昵称、头像等账号信息 | Waline 后台个人资料 | 初始昵称 Nanami |
| 审核、站点 URL、来源白名单 | 服务端 `/etc/nanami-waline.env` | `COMMENT_AUDIT=true`，当前 IP 与预留域名 |

修改本地前端配置后，运行 `pnpm check`、`pnpm type-check`、`pnpm build`，再上传构建结果。上传时保留已有的服务端 Nginx 配置，不要覆盖数据库目录。

## 服务端文件

- 程序：`/opt/nanami-waline/`
- 数据库：`/var/lib/nanami-waline/waline.sqlite`
- 环境配置（包含密钥）：`/etc/nanami-waline.env`，root 只读写权限
- systemd：`nanami-waline.service`，开机启动
- 网站反向代理：`/www/server/panel/vhost/nginx/extension/nanami7-7.cn/waline.conf`
- SSH 隧道管理入口：`/www/server/panel/vhost/nginx/nanami_waline_admin_local.conf`
- 本地安装脚本、依赖锁文件：`scripts/waline/`

检查与重启：

```powershell
ssh.exe hw "systemctl status nanami-waline --no-pager"
ssh.exe hw "journalctl -u nanami-waline -n 50 --no-pager"
ssh.exe hw "systemctl restart nanami-waline"
```

数据库备份（SQLite 在线备份，不是直接复制正在写入的文件）：

```sh
mkdir -p /var/backups/nanami-waline
chmod 700 /var/backups/nanami-waline
sqlite3 /var/lib/nanami-waline/waline.sqlite ".backup '/var/backups/nanami-waline/waline-manual.sqlite'"
chmod 600 /var/backups/nanami-waline/waline-manual.sqlite
```

保留 `/etc/nanami-waline.env` 中的 JWT 密钥、数据库和管理员密码。不要将它们放在网站根目录。依赖固定为 Node v26.14.0、Waline 服务端 1.43.9、后台 0.36.2，服务端安装使用同目录的 `pnpm-lock.yaml`。

## 备案与 HTTPS 完成后

将 `/etc/nanami-waline.env` 的 `SITE_URL` 改成实际正式地址（例如 `https://nanami7-7.cn`），确认 `SECURE_DOMAINS` 包含真实使用的域名，保持 `SERVER_URL=/waline`，再重启服务。宝塔开启 HTTPS 时确认仍包含网站扩展配置，使 `/waline` 与 `/waline-assets/` 代理继续生效。这里的相对地址也支持加密 SSH 管理隧道。

2026-12-16 已完成正式域名切换，并以公网 HTTPS 验证历史留言读取。没有发送新的测试留言或邮件，不能将本轮读取检查视为实际通知投递验收。

## 重新安装

先将 `scripts/waline/` 上传到服务器临时目录，root 执行 `install.sh`。确认服务正常后执行 `bootstrap-admin.py`，最后运行 `activate-nginx.py`。安装器不会覆盖已有环境文件、数据库或管理员；第一次创建的随机管理员密码仅保存于 root 私有文件。安装需要网络访问官方 Node 与 npm 下载源，以及 SQLite、C/C++ 编译工具。
## 管理后台保存提示修复

当前固定的 `@waline/admin 0.36.2` 原始后台保存资料、密码成功后没有明确提示；密码请求失败时也缺少恢复按钮状态的处理。`scripts/waline/patch-admin.py` 对原始依赖包作限定版本、限定匹配次数的补丁：

- 资料保存成功显示“资料已保存。”，失败显示原因并允许重试。
- 密码更新成功显示提示并清空该密码表单；失败显示原因并恢复按钮，不会修改或重设现有密码。
- 仅当存储明确报告为 `leancloud` 时显示 LeanCloud 停服提示。本部署使用 SQLite，不依赖 LeanCloud。
- 管理脚本通过 `/waline-assets/admin.js?v=nanami-feedback-1` 加载以刷新缓存；安装器也会应用补丁。升级后台依赖前必须重新审查匹配点，补丁遇到版本或源码漂移会停止。

若后台仍是旧界面，先按 `Ctrl+F5` 刷新。资料是否保存以重新打开设置页后的值为准，不要因为旧版本没有提示而反复提交密码。

## 评论邮件通知（QQ 邮箱）

此步骤在服务器端执行，不需要重新构建前端。先在 QQ 邮箱设置中开启 SMTP 并获取授权码。不要把授权码发到聊天、写进命令或提交到仓库。

安装器会将 `scripts/waline/configure-mail.py` 安装到 root 专用的 `/usr/local/sbin/nanami-waline-configure-mail`。在自己的 PowerShell 中运行：

```powershell
ssh -t hw /usr/local/sbin/nanami-waline-configure-mail
```

- 邮箱默认 `597458410@qq.com`，按回车确认；发信邮箱与站长收信邮箱相同。
- 在 `QQ SMTP authorization code (hidden):` 后输入授权码，屏幕不显示字符，按回车提交。
- 脚本先通过 `smtp.qq.com:465` 验证 TLS 与 SMTP 登录，不发送测试邮件。验证失败不会写入配置。
- 验证通过后，只更新 SMTP、发信人及站长收信配置，保留数据库、JWT、审核等其他设置；旧环境保存在 root 专用备份目录，新环境文件保持 `0600` 权限。
- 重启后等待评论 API 恢复；激活失败时恢复旧配置并尝试重启。只有显示 `SUCCESS` 才表示本次配置完成。实际投递尚需后续留言／回复验证。

当前固定版本 Waline 会在适用条件满足时通知站长；管理员自己发的评论不触发给自己的新留言通知。回复邮件需要父评论填写真实邮箱，且回复已公开通过审核；自己回复自己、回复管理员等情况会抑制通知。

未完成输入前，SMTP 仍未启用。授权码仅存于服务器 root 私有环境配置；重新配置后的历史备份也可能含有旧授权码，须同样保密。勿把整个环境文件或服务环境输出发到聊天。


## 服务端限定依赖修复（2026-12-07）

直接服务端与后台版本继续固定；独立 package.json/lockfile 中另外限定了三组间接依赖修复。安装时必须同时使用当前 package.json 和 pnpm-lock.yaml，不能只复制旧清单后重新解析版本。线上已在数据库副本与私有网络隔离回归通过后切换。审计仍有剩余告警，版本、验证范围和回滚命令见 [后端依赖修复](security.md)。
