# 自动备份与恢复

适用网站版本：Alter Ego v1.0.2；备份工具已于本次更新。核查日期：2026 年 12 月 7 日。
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

## 旧 DPAPI 备份取回文件（兼容保留）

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

2026-12-07 已在全新 Ubuntu 24.04 用户空间及独立 mount/PID/network namespace 中实际恢复并运行 Nginx、Waline 与状态采集；共享宿主机内核，并非另一台主机。详见下方记录。真实邮件、正式域名、HTTPS 与异机系统引导不在本轮演练范围。

## 2026-12-07 的验证记录

- Linux 上 7 个备份测试通过，覆盖 WAL 已提交数据、校验错误、危险路径/链接拒绝、失败保留旧备份和保留数量。
- 服务器日备份 315,880 字节、22 个文件；全站快照 414,278,731 字节、1,611 个文件。两者均实际隔离解包，SQLite 完整且读到 1 条历史留言。
- 本机取回服务器日备份后生成加密包，包含 33 个文件、1 个私有相册输入；校验、隔离演练与保留解包入口均通过，解包目录 ACL 已核对。
- Windows 计划任务实际执行返回 0；服务器 oneshot 服务返回 success，timer 已启用。
- 此前本机静态站点与 Waline 副本演练正常，4K 视频首帧可解码、范围请求返回 206。首页视频、原图、邮件投递、域名备案状态均未由本轮备份功能改变。

安装或迁移定时任务时，服务器使用 `scripts/backup/install.sh`（root），Windows 使用 `scripts/backup/install-portable-task.ps1`（当前用户）。旧 `install-local-task.ps1` 仅供旧 DPAPI 方案兼容，不要用它覆盖新任务。实际使用前检查任务指向新项目路径，且服务器备份目录是 root 私有目录。

## 新的可迁移加密备份（2026-12-07）

本机任务已改用 `scripts/backup/workstation.py` 和 age X25519 加密，不依赖 Windows DPAPI。新文件在 `D:\MyWeb\Backups\Portable`，旧 `Automatic/*.dpapi` 保留、仍可用原用户解密。服务器备份目录及其日/周定时器不变。

- 每天 20:30 取回最新日备份，连同 `.env.local`、`src/config`、隐藏相册加密输入生成 `inputs-时间.zip.age`。
- 检查服务器最新完整快照；只有未保存的快照才重新下载，生成 `full-时间.tar.gz.age`。不在每日任务重复下载相同的约 395 MiB 文件。
- SSH 传输后核对服务器 SHA-256，再逐文件核对归档清单。age 加密后实际解密回读并检查原始校验值，成功才发布最终文件、执行保留规则。
- 下载失败时尽量保住本机输入，但状态为失败，任务返回非零；旧完整快照不会被失败包替代。
- Python 3.12 可运行本机工具；Linux 使用 Python 3.11 以上。age 是独立工具，恢复不需要原 Windows 用户。

配置在仓库外的 `D:\MyWeb\Backups\backup-config.json`。恢复身份密钥位于 `D:\MyWeb-Recovery\age-identity.txt`，同目录保存恢复脚本、工具与说明；此目录已限制为当前 Windows 用户和 SYSTEM。密钥不打印、不进入 Git、不发到网站；本轮只临时放入私有 Linux 演练环境进行解密，已移除。

**还需人工将 `D:\MyWeb-Recovery` 复制到 U 盘或另一台可信设备。** 单独的文件夹不能抵御整块 D 盘损坏；密钥和密文都仅在这块硬盘上时，仍有共同故障风险。恢复包含解密密钥，应独立保管。程序不能验证用户是否已将密钥保存在另一设备，因此不把“已异地保管密钥”记为完成。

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
| 旧 DPAPI 包、手工 Website/ServerConfig/Waline 备份、旧发布回滚包 | 不由新任务自动删除；删除前按原说明单独核对 |
| 本轮下载与加解密中间件 | 自动任务内的临时目录完成后清理；Linux 演练环境已清理。首次手工下载 `.incoming-full.tar.gz` 已由用户删除，2026-12-07 检查确认不存在 |
| 本地 dist/node_modules、原始图片和视频 | 不纳入备份保留清理；不删除、不压缩原素材 |

这轮没有启用通配符清理部署目录。历史回滚包由明确位置保留，避免将“暂存目录”误当作可直接删除的全部数据。

## 独立 Linux 用户空间恢复验证

日期：2026-12-07。使用从 Ubuntu 官方下载并核对 SHA-256 的全新 Ubuntu 24.04 基础系统，重新安装 Nginx、Python、age、pnpm；从 Node 官方重新下载匹配的 Node 26.14.0 并核对 SHA-256。按备份锁文件下载 Waline 依赖，没有复制生产 `node_modules`。

应用运行在独立 mount/PID/network namespace，仅启用环回网卡，因此不会访问生产 Waline 或发出通知邮件。网站静态文件、数据库和配置来自完整快照，本机可迁移密文中的 33 个文件在 Linux 解密恢复，原 Windows DPAPI 环境没有参与。

21 项检查通过：7 个页面、经 Nginx 读取留言、SQLite 完整性和 1 条历史留言、配置及数据库权限、状态采集与 JSON 接口、开屏视频保留及 Range 206、私有原图不存在且直链拒绝、可迁移环境配置和私有输入恢复、真实私有 PNG 内存解密与错误密码拒绝。未执行真实邮件发送、访客新留言、备案、证书或远端 Umami 验收。

演练修正了恢复脚本独立路径计算、Node 的 libatomic1 运行库和恢复后的文件读取权限。演练脚本为 `prepare-linux-lab.sh`、`stage-linux-restore.py`、`install-lab-node.sh`、`run-linux-restore.py`，限用于专门的实验目录；首次安装依赖期间需要网络，应用验收阶段断开外网。报告保存在本机 `.artifacts/backup/linux-recovery-20261207.json`。宿主机共享内核与硬件，完整的新云主机重建仍是比本轮更强的一层验证。

本轮最终验证：服务器备份测试 9 项、本机备份测试 6 项通过；Windows 备份任务实际运行返回 0。Linux 最终报告中留言 API 返回正常且 count=1。已清理约 2.60 GB（文件逻辑字节）的本轮 Linux 实验目录，线上 Waline 仍 active，磁盘恢复到约 28 GiB 可用。

`D:\MyWeb\Backups\Portable\.incoming-full.tar.gz` 是首次手工取回的明文临时归档，包含配置凭据，位于私有 ACL 目录；其加密副本已成功验证。此前删除命令被自动审批检查以 `blocked by policy` 拒绝，未换用其他方式删除。2026-12-07 用户已手动删除，随后检查确认文件不存在；加密 `.age` 包、密钥与恢复材料继续保留。

可选手动清理：旧 Windows 恢复演练目录 `C:\Users\59745\AppData\Local\Temp\nanami-restore-krrl4d2k`（约 770 MiB）及旧 DPAPI 解包目录 `D:\MyWeb\Backups\Automatic\.restore-a28ccac1d58c4312a146f5548e9d6bf4`（约 1.1 MiB）。二者为演练输出，含恢复后的明文配置；现有已验证的加密归档和恢复报告独立保存。本次仅盘点，未删除。恢复工具原始 ZIP（约 5.3 MiB）也可在保留已解压的 age 可执行文件后删除；备份包、清单、状态、锁文件、配置和恢复密钥保留。
