# 服务器状态

关于页的服务器状态展示当前云服务器的真实 CPU、内存、根磁盘和系统概况。

## 组成

- 前端配置：`src/config/serviceConfig.ts` 的 `serverStatusUrl`，当前为 `/api/server-status`。
- 卡片：`src/components/features/AboutServerMetrics.astro`。
- 刷新逻辑：`src/scripts/server-metrics.js`，每 5 秒请求一次；后台标签页暂停请求。超时为 8 秒，超过 30 秒未更新的采集数据会被标记为不可用。
- 采集器：`scripts/server-status/collect.py`，仅用 Python 标准库，每 5 秒原子替换一个 JSON 文件。CPU 百分比取相邻采样的计数差；内存按 MemAvailable 计算；磁盘为根文件系统的已用 / 总量。
- 系统服务：`nanami-server-status.service`，随开机启动，以 systemd 动态用户运行，没有网络能力，内存上限 48 MiB。
- Nginx 只读接口：`/api/server-status`，通过宝塔站点扩展配置指向 `/run/nanami-server-status/status.json`。不开额外端口，不依赖宝塔管理 API。

公开 JSON 仅有采集时间、CPU 使用率/核数/负载、内存/磁盘总量及用量、系统类型（Linux，不含发行版、内核版本及架构）；不采集主机名、IP、进程、账号或任何密钥。接口禁止缓存，不提供历史记录。

## 本地预览

本地卡片使用 `/api/server-status/` 以满足 Astro 的尾斜杠检查；Vite 开发代理去掉尾斜杠，再将请求转发到当前云服务器 `http://121.37.223.223`。更换服务器时修改 `astro.config.mjs` 中该开发代理的 target；生产网页保持同源路径，会自动跟随网站的 HTTP / HTTPS。

## 安装与更新

将 `scripts/server-status/` 上传到服务器后，以 root 执行该目录的 `install.sh`。安装脚本先备份已有采集器、服务单元及本功能的 Nginx 扩展配置到 `/var/backups/nanami-server-status/时间戳/`，启动采集服务，通过 Nginx 配置检查后再平滑重载。

当前服务器路径：

- 采集器：`/usr/local/lib/nanami-server-status/collect.py`
- 服务单元：`/etc/systemd/system/nanami-server-status.service`
- Nginx 扩展：`/www/server/panel/vhost/nginx/extension/nanami7-7.cn/server-status.conf`

检查：

```sh
systemctl status nanami-server-status --no-pager
journalctl -u nanami-server-status -n 30 --no-pager
curl -fsS -H 'Host: nanami7-7.cn' http://127.0.0.1/api/server-status
```

采集器测试（Linux 或装有 Python 的环境）：

```sh
python3 -m unittest discover -s scripts/server-status -p 'test_*.py' -v
```

## 暂停或移除

`systemctl disable --now nanami-server-status` 会停止并取消开机采集。若不再使用，请删除上述单个 Nginx 扩展文件，通过 `/www/server/nginx/sbin/nginx -t` 后重载 Nginx，并把前端 `serverStatusUrl` 设为空后重新构建。无需修改宝塔主站点配置。
