# 3489 本机入口与切网适配（LOCAL）

2026-11-21：本机从 `192.168.0.103` 切到 `6.102.129.86` 后，原监听及 Identity 来源仍指向旧 IP。同步新来源后，系统 HTTP 代理仍转发新地址，代理返回 502，而直连为 200。为当前本机地址增加精确代理绕过后，内置浏览器实际显示登录页。

## 使用入口

- 本机固定入口：`http://127.0.0.1:3489/zhiban`。只接受 GET/HEAD，302 跳到当前正式体验来源，不代理登录 POST。
- 其他设备使用当前物理网络 IP。当前地址记录在 `/home/zxm/.local/state/zb-new.BcKQYg/lan-network-adapter/current-url.txt`，不同网络之间仍需网络可达。
- IP 改变后，浏览器通常需要重新登录。收藏本机固定入口，避免继续访问旧 IP。

## 已安装的适配器

源码：`scripts/zhiban-local/lan-network-adapter.cjs`；独立检查：同目录 `lan-network-adapter.test.cjs`。

本机部署为用户服务 `zhiban-lan-network-watch.service`，受限配置及固定执行副本位于 `/home/zxm/.local/state/zb-new.BcKQYg/lan-network-adapter/`，目录 0700，配置和备份 0600。配置只引用已有 receipt 签名密钥路径，不复制密钥到仓库。

适配器每 5 秒观察一次 IPv4 默认出口，连续两次一致后执行。忽略代理 TUN、WireGuard、Docker 等虚拟接口；无有效出口时等待。地址变化时：

1. 验证原 receipt、安装指纹及私有配置闭包；实例必须正在运行，且不处于维护隔离状态。
2. 用文件锁串行化自身操作，并取得实例已有 `.operation-lock`；变更前检查配置未被其他操作修改。
3. 备份运行配置、receipt、安装日志、入口配置及代理绕过列表。
4. 正常停宿主，只更新 HTTP 来源及对应签名绑定，启动同一已核验 release；不修改数据库、账户权限或 Identity 授权策略。
5. 更新当前物理地址监听、固定本机跳转及系统代理的精确本机 IP 绕过；保留用户其他绕过配置。
6. 核对页面、匿名拒绝、正确/旧来源边界和本机跳转。nginx 异步重载有短暂就绪等待；失败时恢复本轮配置。

状态检查：

```bash
systemctl --user status zhiban-lan-network-watch.service --no-pager
journalctl --user -u zhiban-lan-network-watch.service -n 20 --no-pager
cat /home/zxm/.local/state/zb-new.BcKQYg/lan-network-adapter/current-url.txt
```

手工部署、数据库维护或恢复前，先停止该服务；新宿主就绪后再启动，避免两个运维流程同时改运行配置：

```bash
systemctl --user stop zhiban-lan-network-watch.service
# 完成宿主更新或维护，确认宿主就绪
systemctl --user start zhiban-lan-network-watch.service
```

此服务只适配正在运行的本地签名实例，不负责启动 PostgreSQL、不清除维护旗标，也不自动覆盖中断后不一致的签名配置。IPv6-only 网络不在本包范围。

## 验证范围

- 真实内置浏览器：新网络地址已显示登录页。
- 本机固定入口：跳转到当前地址并返回 200；固定入口 POST 拒绝。
- 当前来源管理员登录与平台权限检查通过；旧来源登录请求为 403。
- 首次安装固定入口成功；再次执行为 UNCHANGED。
- 独立检查覆盖物理出口选择、无网络拒绝、用户代理配置保留、入口重写幂等、凭据篡改/闭包漂移/错误签发密钥拒绝。
- 用户服务已启动并启用。未主动断开当前网络；下一次实际 DHCP 地址变化的端到端切换仍需自然切网核对。无 GitHub CI、提交或推送。
