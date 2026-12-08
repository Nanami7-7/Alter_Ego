# 自动备份与恢复

本页是备份位置、保留规则和恢复方法的唯一维护入口。核查日期：2026 年 12 月 7 日。
项目工作目录：`D:\MyWeb\Aemeath`。

## 已启用的备份

| 位置 | 时间与保留数量 | 包含内容 |
| --- | --- | --- |
| 服务器 `/var/backups/nanami` | 北京时间每日 04:20，随机延后最多 10 分钟；保留最近 14 份日备份 | Waline SQLite 在线快照、邮件环境配置、服务定义、启动脚本与 Nginx 相关配置 |
| 同一服务器 | 周日随日备份生成全站快照；首次定时运行若尚无全站快照也生成；保留最近 4 份 | 日备份内容，加当前线上站点全部静态文件 |
| 本机 `D:\MyWeb\Backups\Portable` | 每日 20:30；保留最近 30 份输入包、4 份完整快照 | age 加密的本机输入和最新服务器日备份；服务器有新完整快照时自动取回 |

Windows 任务名为 `Nanami Website Backup`，以当前登录用户运行，无需保存 Windows 密码。关机期间不会执行；设置为登录并恢复可用后补跑，需有网络与可用的 SSH 别名 `hw`。服务器日备份须不超过 48 小时、完整快照不超过 9 天；取回失败仍保存本机输入，但任务以失败状态结束并给出警告。

服务器备份与网站放在同一块磁盘，不能抵御整台服务器丢失。本机现在自动取回日备份及新的每周完整站点快照，已形成服务器之外的副本。源码与页面改动依靠 Git 提交、推送保存，不包含在本机自动备份的全部范围内。

## 查看运行状态

在 Windows PowerShell 中：

~~~powershell
Get-ScheduledTask -TaskName 'Nanami Website Backup' | Get-ScheduledTaskInfo
python 'D:\MyWeb\Aemeath\scripts\backup\workstation.py' health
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
python 'D:\MyWeb\Aemeath\scripts\backup\workstation.py' backup
~~~

服务器使用 SQLite 在线备份接口，包含已提交的 WAL 数据；不直接复制运行中的数据库文件。生成归档后先验 SHA-256、文件大小与 SQLite 完整性，再在私有临时目录解包核查。校验失败不会替换已有有效备份，定时任务失败可从 `journalctl -u nanami-backup.service` 查看原因。备份进程限制为 35% 的一个 CPU 核心配额、256 MB 内存上限，降低对网站服务的影响。


## 当前可迁移加密备份

本机任务已改用 `scripts/backup/workstation.py` 和 age X25519 加密，不依赖 Windows DPAPI。新文件在 `D:\MyWeb\Backups\Portable`，旧 `Automatic/*.dpapi` 保留、仍可用原用户解密。服务器备份目录及其日/周定时器不变。

- 每天 20:30 取回最新日备份，连同 `.env.local`、`src/config`、隐藏相册加密输入生成 `inputs-时间.zip.age`。
- 检查服务器最新完整快照；只有未保存的快照才重新下载，生成 `full-时间.tar.gz.age`。不在每日任务重复下载相同的约 395 MiB 文件。
- SSH 传输后核对服务器 SHA-256，再逐文件核对归档清单。age 加密后实际解密回读并检查原始校验值，成功才发布最终文件、执行保留规则。
- 下载失败时尽量保住本机输入，但状态为失败，任务返回非零；旧完整快照不会被失败包替代。
- Python 3.12 可运行本机工具；Linux 使用 Python 3.11 以上。age 是独立工具，恢复不需要原 Windows 用户。

配置在仓库外的 `D:\MyWeb\Backups\backup-config.json`。恢复身份密钥位于 `D:\MyWeb-Recovery\age-identity.txt`，同目录保存恢复脚本、工具与说明；此目录已限制为当前 Windows 用户和 SYSTEM。密钥不打印、不进入 Git、不发到网站；本轮只临时放入私有 Linux 演练环境进行解密，已移除。

**U 盘恢复密钥验收已通过。** 2026-12-08 确认 `E:\MyWeb-Recovery` 位于 USB 设备上，8 个恢复文件与 D 盘副本的 SHA-256 一致。已用 U 盘上的 age 和密钥完整解密本机 2026-12-07 的最新输入包和整站快照，并核对两份加密包的校验值。U 盘保存恢复工具与密钥，加密备份保存在 `D:\MyWeb\Backups\Portable`。如果需要在服务器和 D 盘同时丢失时恢复，还需要另外保留加密备份副本。

恢复新包（示例，目标必须是全新目录，放在受权限保护的恢复目录中）：

~~~powershell
python 'D:\MyWeb-Recovery\scripts\workstation.py' recover --archive 'D:\MyWeb\Backups\Portable\inputs-实际时间.zip.age' --identity 'D:\MyWeb-Recovery\age-identity.txt' --age 'D:\MyWeb-Recovery\tools\age\age.exe' --destination 'D:\MyWeb-Recovery\RecoveredInputs'
python 'D:\MyWeb-Recovery\scripts\workstation.py' recover --archive 'D:\MyWeb\Backups\Portable\full-实际时间.tar.gz.age' --identity 'D:\MyWeb-Recovery\age-identity.txt' --age 'D:\MyWeb-Recovery\tools\age\age.exe' --destination 'D:\MyWeb-Recovery\RecoveredFull'
~~~

在 Linux 安装 age 和 Python 后，同样使用 `recover`，将 `--age` 改为 `age`。先恢复完整包取得 `site/`，再恢复最新日包中的 `server/snapshot.tar.gz`，将更新的数据库和配置覆盖到隔离恢复材料中；不要用旧完整快照里的数据库覆盖较新的日备份。`local/` 包含重建隐藏相册所需的密码配置及加密输入。

## 失败与过期提示

本机 `Portable/备份状态.html` 和 `status.json` 显示最近尝试、成功时间、快照名称和错误摘要。状态页每分钟重新计算过期时间，重新打开/刷新会载入最新运行记录。没有网络请求，不公开任何配置内容。

- 日备份、本机取回的服务器日备份超过 48 小时、完整快照超过 9 天会提示异常；新一次运行失败或文件缺失也会提示。
- `Nanami Website Backup Health` 在登录时及每天 21:30 检查；异常时任务退出码为 1。备份正在运行时用同一文件锁避免抢写。
- 服务器 `nanami-backup health` 检查日/周快照过期及最近一次备份是否失败，非正常返回 1；服务失败还可查 systemd 日志。
- 本轮采用本机状态页和计划任务状态，不发送通知邮件。电脑关机期间没有取回、检查或通知能力；没有承诺自动弹窗。

## 保留与清理规则

| 类型 | 规则 |
| --- | --- |
| 服务器日快照 | 成功验证新备份后保留 14 份 |
| 服务器完整快照 | 成功验证后保留 4 份，通常按周生成 |
| 本机新日包 | 正常取回日备份后保留 30 份；网络失败时不触发日包清理 |
| 本机新完整包 | 校验成功后保留 4 份；同一服务器快照不重复取回 |
| 旧 DPAPI 包、手工 Website/ServerConfig/Waline 备份 | 不是当前备份入口；新完整快照取回、解密校验与恢复材料核对成功后才能手动去重 |
| 本轮下载与加解密中间件 | 自动任务内的临时目录完成后清理；Linux 演练环境已清理。首次手工下载 `.incoming-full.tar.gz` 已由用户删除，2026-12-07 检查确认不存在 |
| 本地 dist/node_modules、原始图片和视频 | 不纳入备份保留清理；不删除、不压缩原素材 |

部署回滚与临时文件按 [清理规则](housekeeping.md) 管理，不能混用标准日/周备份保留规则。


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

2026-12-07 已在全新 Ubuntu 24.04 用户空间及独立 mount/PID/network namespace 中实际恢复并运行 Nginx、Waline 与状态采集；共享宿主机内核，并非另一台主机。详见下方记录。真实邮件、正式域名、HTTPS 与异机系统引导不在本轮演练范围。


## 旧 DPAPI 备份

`D:/MyWeb/Backups/Automatic/*.dpapi` 依赖原 Windows 用户环境。仅恢复这些旧文件时，使用 `scripts/backup/local-backup.ps1` 的 `Verify` / `RestoreTest` / `Extract` 模式，并指定实际 `-Archive`。新包使用上面的 age 恢复方式。

## 恢复验证边界

2026-12-07 已用独立 Ubuntu 24.04 用户空间从可迁移加密备份重建站点、留言和状态服务；只监听隔离网络，邮件禁用。该环境共享宿主机内核，不是另一台物理主机。真实收信、正式域名和 HTTPS 仍另行验收。

旧阶段过程和输出路径从 Git 历史查看，不继续在本页追加逐轮验收长记录。离线工具包 `D:/MyWeb-Recovery/` 的说明属于应急副本，不是另一个维护入口。
