# 已安装实例新增系统管理员

新增入口适用于本机已签名的 PG18 实例。它沿用部署中登记的两名独立审批人，通过本机维护执行器新增一个平台管理员。原管理员、权限、首装记录和教学成员关系保留。普通开户页面继续只创建学生或教师类型的普通账户。

1. 在签名安装的 release 目录执行 `platform-appointment-propose RUNTIME PG_DATA PG_SOCKET PG_PORT RECIPIENT NEW_MANIFEST`。清单绑定受领人引用、实例与安装指纹、数据库端点与系统标识、当前管理员授权快照以及预定的新账号和授权 ID，有效期 30 分钟。
2. 两名登记人员各自核验身份和清单，以 Ed25519 签署同一份 UTF-8 `JSON.stringify(manifest)` 输出。信封只包含原 `manifest`、Base64 `operatorSignature` 和 Base64 `approverSignature`，保存在本机 0600 文件。
3. 执行 `platform-appointment-preflight RUNTIME APPROVAL` 核对双签、有效期、原实例和管理员状态。停写、停止宿主并备份三库及应用数据，再以本机专用 Unix socket 启动数据库，提供与实例绑定的维护标记。
4. 执行 `platform-appointment-apply RUNTIME APPROVAL NEW_PRIVATE_CREDENTIAL_FILE`。工具取得宿主共用维护锁，复核三库指纹和管理员状态。账号、授权、Argon2 首密及三条审计事件在同一数据库事务中写入。密码生成后写到 0700 目录下的 0600 JSON 文件。执行结束以原实例审计和实际登录确认文件对应的账号已生效。如果提交回执丢失，以清单命令 ID 查证三条审计事件及账号、授权和凭据关系，保留已写文件用于确认。
5. 恢复原监听和宿主，验证新管理员登录、平台管理、直接开户及普通用户设密登录。通过受限文件交付新账号。

隔离 PG18 副本验证覆盖签名、目标实例及端点、过期及陈旧清单、宿主锁、交付文件冲突、重放、原授权和首装记录保留、审计、HTTP 模式登录、直接开户和普通账号设密登录。实际 3489 的任命需对应本次清单的双签。 [验收记录](evidence/zhiban-platform-admin-appointment-local.json)
