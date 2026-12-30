# 第一阶段实施说明

2026-12-12 · 基线 55e764f6 · [页面清单](PAGE-INVENTORY.md) · [验收](VISUAL-QA.md)

## 取舍

沿用完成计划与 12 月 12 日的体验审查、学生交付及教师工作区记录，复看 ui-ux 目录的既有审查与截图。先处理入口、阅读、批改和教务高频操作。参考 UI/UX Pro Max 中教育产品、颜色、排版与无障碍建议。保留原有 Next.js、React、TypeScript、Tailwind 和静态 HTML 共存的架构。

- design-system.css 在基础样式及工作区样式之后加载，通过登录状态、data-studio 和显式 .zb-ui 限定范围。图文段落仅在讲义内设置行高、宽度和段落层级。未改动课件内部样式、播放器脚本和内容安全策略。
- design-system.js 提供本地矢量素材与外壳增强。admin-shell.js 复用已有页面更新监听，按已渲染工作区切换标记。只有现有导航才有折叠按钮。标签页仅保存侧栏展开偏好，未把账号或业务数据写进偏好存储。已加载的工作台空间列表只与对应工具栏共用，独立子页仍按现有身份读取。
- 课程卡使用已有 courseHref 和真实的 offering、resume_activity_id、teacher_role 与管理能力。不引入第二份成绩、任务推断或模拟数据。讲义保留原阅读器的返回与上下项逻辑，补充可见目录位置和 Escape。
- 待评分、成绩簿、总评的页面读取复用原展示层的 GET 队列，减少与工具栏空间读取并发争用。写命令和导出不重放，授权、令牌、游标和结果口径不变。活动标题通过本页活动 ID 映射取得，手机仍可看到对应版本。
- 教学班查询先处于未搜索状态。结果行标签从实际列头派生，不维护重复字段定义。删除操作保留原有确认和接口。
- index.html、grading.html 与 management.html 引用同一套资源。在 scripts/zhiban-local/server.ts、scripts/zhiban-local/trial-content.ts、lib/zhiban/infrastructure/production/http.ts 补齐静态资源清单。没有增加业务接口、数据库变更、权限规则或项目依赖。

## 本地查看

直接打开 [index.html](index.html)，与 screenshots 目录一起保留即可离线对照。也可在项目根执行下列命令独立托管报告，仅绑定本机。若该端口已运行，直接打开 [本地对照](http://127.0.0.1:4176/)。

```bash
python3 -m http.server 4176 --bind 127.0.0.1 --directory docs/v2/ui-ux/2026-12-12-v1
```

报告的片段地址可分享给有本地副本的评审人，例如 #reader、#grades-mobile。截图的测试账号与教务内容均来自隔离夹具。未随报告分发密码、会话、连接串或数据库文件。

## 验证和推广边界

视觉样本来自本机 3491 的独立 PG18 教学班。功能回归另用 3492 与一次性 PG18，执行仓库已有的验证入口。要求本机已备齐 PG18 运行库、Node 依赖和 Playwright 浏览器，指定 ZHIBAN_PG18_BIN，截图输出使用独立临时目录。

```bash
node scripts/zhiban-deploy/run-production-tool.cjs verify-install --side-by-side --student-experience --teacher-workspace
```

不对 3489、真实班级或生产服务执行上述验收。推广前先复核本页清单、视觉方向及未覆盖角色。若撤回本批，成组复原本批 HTML 引用、脚本和资源注册，保留基线的其他改动。无数据库回退步骤。未执行 Git 提交、推送、云端 CI 或正式部署。
