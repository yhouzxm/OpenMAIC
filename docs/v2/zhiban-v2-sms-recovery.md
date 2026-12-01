# P3 短信验证与密码找回

普通师生在「个人设置 → 账户安全」输入本人手机号和当前密码，经短信验证码验证后绑定号码。使用生日初始密码的用户需先修改密码。登录页的「忘记密码？」使用学号或工号、已验证号码和验证码设置新密码。目录里已有的手机号只作联系信息，不能直接用于重置。

本轮的接入范围为已通过直接开户创建的普通教师和学生、中国大陆手机号及一次绑定。机构管理员、系统管理员和曾持有相应管理授权的账户仍走受控恢复。一个号码只绑定一个账户，换绑或无法接收原号码短信时由现有人工恢复渠道处理。

验证码五分钟有效，每次请求最多试五次。发送按服务、网络来源、号码和账号限频。公开发送接口采用统一响应，目录及手机号匹配结果不会返回给访客。手机号、会话标识和验证码只在数据库保存带密钥摘要。密码更新复用现有密码策略，在同一事务使用验证码、更新密码凭据和安全 epoch，并记录不含验证码或手机号的审计事件。更新后原有会话失效。

## 启用所需配置

在已安装实例的受限 `serviceEnvironment.file` 中加入以下配置。文件权限应为 0600，配置与安装签名按现有运行宿主流程一起更新。变量与运营备份一起妥善保管，HMAC 密钥应为独立、稳定的 32 字节随机值，使用 64 位小写十六进制表示。

```dotenv
OPENMAIC_RECOVERY_SMS_ENABLED=1
OPENMAIC_RECOVERY_SMS_ACCESS_KEY_ID=
OPENMAIC_RECOVERY_SMS_ACCESS_KEY_SECRET=
OPENMAIC_RECOVERY_SMS_SIGN_NAME=
OPENMAIC_RECOVERY_SMS_TEMPLATE_CODE=
OPENMAIC_RECOVERY_SMS_HMAC_KEY=
```

阿里云 RAM 凭据只需短信发送权限。模板需通过审核，使用 `code` 作为验证码变量。适配器按阿里云 ACS3 签名调用 `SendSms`。  
[阿里云签名文档](https://www.alibabacloud.com/help/en/sdk/product-overview/v3-request-structure-and-signature) · [阿里云短信参数说明](https://www.alibabacloud.com/help/en/sdk/developer-reference/python-faq)

以对浏览器有效的 HTTPS 地址提供入口。已有实例需在备份后应用 account-opening 0013 迁移，并用新构建生成安装参考、更新 receipt 和 ledger。开放入口前使用获授权的号码验证一条真实短信，确认收码及重置后重新登录，再对用户启用。HTTP 或服务配置缺失时，登录和个人设置会隐藏该入口。

## 验证范围

隔离 PG16 使用真实受限数据库角色、Identity 凭据与会话、完整短信 HTTP 适配器和测试发送器。覆盖联系人未验证拒绝、授权与 Origin 边界、验证码一次性消费及并发、有效期和错误次数、限频、旧密码及会话失效、新密码登录。另用隔离浏览器验证可见入口、两次密码一致性、绑定流程与已验证状态。阿里云真实投递和现有运行实例仍待凭据与 HTTPS 配置验收。

新版宿主已构建。独立 PG18 安装参考 SHA-256 为 `14a63cda0798ec82ec26e621629815a63b6e0041d1db59d74c2d270236bf7c01`，生成时未读取现有运行实例。阿里云适配器使用隔离网络响应验收请求结构和失败处理。
