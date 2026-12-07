# 自动备份与恢复

适用版本：Nanami v1.0.2。核查日期：2026 年 12 月 7 日。
项目工作目录：`D:\MyWeb\Aemeath`。

## 已启用的备份

| 位置 | 时间与保留数量 | 包含内容 |
| --- | --- | --- |
| 服务器 `/var/backups/nanami` | 北京时间每日 04:20，随机延后最多 10 分钟；保留最近 14 份日备份 | Waline SQLite 在线快照、邮件环境配置、服务定义、启动脚本与 Nginx 相关配置 |
| 同一服务器 | 周日随日备份生成全站快照；首次定时运行若尚无全站快照也生成；保留最近 4 份 | 日备份内容，加当前线上站点全部静态文件 |
| 本机 `D:\MyWeb\Backups\Automatic` | 每日 20:30；保留最近 30 份加密包 | 本机 `.env.local`、`src/config/**`、`private-gallery/**`，及取回的最新服务器日备份 |

Windows 任务名为 `Nanami Website Backup`，以当前登录用户运行，无需保存 Windows 密码。关机期间不会执行；设置为登录并恢复可用后补跑，需有网络与可用的 SSH 别名 `hw`。服务器日备份须不超过 48 小时；取回失败仍保存本机输入，但任务以失败状态结束并给出警告。

服务器备份与网站放在同一块磁盘，不能抵御整台服务器丢失。本机自动取回的是日备份，**不含每周完整站点**；完整站点异地副本仍列为后续事项。源码与页面改动依靠 Git 提交、推送保存，不包含在本机自动备份的全部范围内。

## 查看运行状态

在 Windows PowerShell 中：

~~~powershell
Get-ScheduledTask -TaskName 'Nanami Website Backup' | Get-ScheduledTaskInfo
Get-Content -LiteralPath 'D:\MyWeb\Backups\Automatic\last-run.json'
ssh hw systemctl list-timers nanami-backup.timer --no-pager
ssh hw systemctl show nanami-backup.service -p Result -p ExecMainStatus
ssh hw /usr/local/sbin/nanami-backup status
~~~

`LastTaskResult = 0`、`Result=success` 表示最近执行成功。上面的输出仅为状态摘要；勿把备份或解密后的配置放进网站目录或 Git。

## 手动补一份备份

~~~powershell
# 服务器：日备份加完整站点，完成后自动验证。
ssh hw /usr/local/sbin/nanami-backup snapshot --full

# 本机：配置、隐藏相册加密输入、服务器最新日备份。
powershell.exe -NoProfile -File 'D:\MyWeb\Aemeath\scripts\backup\local-backup.ps1'
~~~

服务器使用 SQLite 在线备份接口，包含已提交的 WAL 数据；不直接复制运行中的数据库文件。生成归档后先验 SHA-256、文件大小与 SQLite 完整性，再在私有临时目录解包核查。校验失败不会替换已有有效备份，定时任务失败可从 `journalctl -u nanami-backup.service` 查看原因。备份进程限制为 35% 的一个 CPU 核心配额、256 MB 内存上限，降低对网站服务的影响。

## 从本机加密包取回文件

需使用创建备份时的 Windows 用户及其 DPAPI 密钥环境。CurrentUser 加密并不保证换电脑或重装系统后仍可解密；应另存可恢复的密钥材料，或在迁移前通过原环境取回配置，必要时重新配置邮箱授权码。

在 PowerShell 中选取一份备份（示例为最新一份）：

~~~powershell
$taskArchive = Get-ChildItem -LiteralPath 'D:\MyWeb\Backups\Automatic' -Filter '*.dpapi' -File |
    Sort-Object LastWriteTime -Descending | Select-Object -First 1

# 只校验，不保留解包文件。
powershell.exe -NoProfile -File 'D:\MyWeb\Aemeath\scripts\backup\local-backup.ps1' -Mode Verify -Archive $taskArchive.FullName

# 实际解包校验，结束后自动清理演练目录。
powershell.exe -NoProfile -File 'D:\MyWeb\Aemeath\scripts\backup\local-backup.ps1' -Mode RestoreTest -Archive $taskArchive.FullName

# 需要取回文件时使用 Extract：保留新建的私有目录，不覆盖生产站点。
powershell.exe -NoProfile -File 'D:\MyWeb\Aemeath\scripts\backup\local-backup.ps1' -Mode Extract -Archive $taskArchive.FullName
~~~

`Extract` 的 JSON 输出中 `recoveryDirectory` 是恢复目录；目录名为 `.restore-随机编号`，位于 `Backups/Automatic` 内，只允许当前用户和 SYSTEM 访问。内容为：

- `local/.env.local`、`local/src/config/`、`local/private-gallery/`：本机输入。
- `server/snapshot.tar.gz`：如果当次取回成功，包含服务器日备份；先核对 `serverIncluded`。
- `MANIFEST.json`：文件大小及校验值清单。

解包后配置可能含凭据；仅在受限目录中使用，完成恢复后删除不再需要的解包副本。不要将整个恢复目录上传到网站。

## 在 Linux 中核验与隔离恢复

登录服务器后，以下命令只在私有临时目录演练，不覆盖在线文件：

~~~sh
snapshot=$(nanami-backup latest-small)
nanami-backup verify "$snapshot"
nanami-backup restore-test "$snapshot"
~~~

完整站点演练需将 snapshot 替换为 nanami-backup status 列出的 full-.../snapshot.tar.gz。本机包中取回的归档也可以上传到管理员私有目录后用上述命令检查。

需要手动保留服务器归档中的文件时，先校验，再以 root 在**全新私有目录**解包：

~~~sh
# $snapshot 是已选定并验证的归档，绝不能以网站根目录作为恢复目录。
umask 077
recovery=$(mktemp -d /var/backups/nanami/recovery-XXXXXXXX)
nanami-backup verify "$snapshot"
tar -xzf "$snapshot" -C "$recovery" --no-same-owner
printf '%s\n' "$recovery"
~~~

归档内 `data/waline.sqlite` 是数据库快照，`config/` 按原绝对路径去掉开头的 `/` 保存配置，`site/` 只出现在完整站点快照中。`MANIFEST.json` 留在网站根目录之外。

## 真正故障时的恢复顺序

1. 留存故障现场与当前文件。先选一份校验通过的备份，确认日期；日备份恢复留言与配置，完整快照恢复当时的网站。只有服务器日备份时，需要另从 Git 构建网站或取回已有完整副本。
2. 在目标 Linux 主机准备 Nginx、Python 3.11 以上及兼容的 Node.js，创建 Waline 服务用户。原环境为 Node.js 26.14.0、Waline 1.43.9、pnpm 9.14.4；这些依赖和宝塔本体不包含在快照中。
3. 恢复全站静态文件；恢复 Waline 启动文件与锁文件，安装锁定依赖。核对路径、服务账户和 Nginx include，不整份覆盖不同主机的全局配置。
4. 停止 Waline 后恢复数据库快照。旧库及其 WAL/SHM 一起留档；恢复文件属主为服务用户，权限为 0600。恢复邮件环境变量为 root:root、0600，勿打印或公开其内容。
5. 恢复状态采集脚本、服务定义、备份脚本与 timer；核对 Node 路径与权限，执行 systemctl daemon-reload。通过 nginx -t 后再重载站点并启动服务。
6. 验证首页、公开相册、隐藏相册错误密码与直链保护、留言历史、统计页与 /api/server-status。再验证真实邮件投递、Umami 采集、正式域名及 HTTPS，确认后恢复定时任务。

这一节是恢复操作顺序，**本轮未在新 Linux 主机完整执行**，不要将隔离解包校验等同于完整灾难恢复。

## 2026-12-07 的验证记录

- Linux 上 7 个备份测试通过，覆盖 WAL 已提交数据、校验错误、危险路径/链接拒绝、失败保留旧备份和保留数量。
- 服务器日备份 315,880 字节、22 个文件；全站快照 414,278,731 字节、1,611 个文件。两者均实际隔离解包，SQLite 完整且读到 1 条历史留言。
- 本机取回服务器日备份后生成加密包，包含 33 个文件、1 个私有相册输入；校验、隔离演练与保留解包入口均通过，解包目录 ACL 已核对。
- Windows 计划任务实际执行返回 0；服务器 oneshot 服务返回 success，timer 已启用。
- 此前本机静态站点与 Waline 副本演练正常，4K 视频首帧可解码、范围请求返回 206。首页视频、原图、邮件投递、域名备案状态均未由本轮备份功能改变。

安装或迁移定时任务时，可在项目中使用 `scripts/backup/install.sh`（服务器 root）与 `scripts/backup/install-local-task.ps1`（Windows 当前用户）。实际使用前检查任务指向新项目路径，且服务器备份目录是 root 私有目录。
