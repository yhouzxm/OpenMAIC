# P5／P6 项目学习困难自报与支持跟进

2026-12-09，接续原 P1–P7 的项目学习、人工支持和效果回看。复用现有 PBL 固定项目版本、小组共同提交、课程 Tutor、Identity 守卫、不可变事件和命令回执。

## 师生使用

学生进入 PBL 小组，可展开“说明我遇到的困难”，选择里程碑、当前环节、对下一步的把握和希望获得的帮助，再写明具体困难。可以跳过自报，继续编辑、确认和提交共同成果。求助不受作业截止限制，实际提交继续遵守原截止、重交、全员确认规则。已收到教师评价的作品提供“就本次反馈求助”入口。

求助仅供本人当前学号和本班教师查看，其他组员只能看到自己的记录。教师在项目小组列表查看待跟进数，进入小组回应。学生可选择“已经能继续学习”或“仍需要帮助”，并留下说明。学生选择 AI 辅导时可进入已有课程 Tutor，开通、模型和私人对话权限沿用原能力。

每次求助固定当时的项目版本、里程碑、原 Enrollment、共享成果修订及本人有权查看的最近共同提交。后续共同提交包含同一成员和同一 Enrollment 时，双方可打开前后作品。教师可在出现后续作品后保存复核结论与说明，复核事件固定该次作品 ID。教师结论与学员自报分别呈现。共同成果及其教师评价继续使用原页面。

## 数据、API 与并发

复用 `zhiban_pbl.events` 的追加事件及 `commands` 的幂等回执，使用 REQUEST_SUPPORT、REPLY_SUPPORT、CHECK_SUPPORT、REVIEW_SUPPORT 四种命令。现有 `/api/zhiban/pbl/:tenant/offerings/:offering` 接收命令；GET 的 `kind=SUPPORT&group=...` 查询每页20条，以请求事件ID翻页。数据库表结构无需新增迁移。

来源和操作者由服务端确定。学生当前角色、本人 Enrollment、小组在班关系、教师当前课程授权、租户和 CSRF 继续通过原授权路径核对。支持写入沿用多方 Identity 预锁和课程／小组锁顺序；响应和复核比较记录 revision，同一版本并发操作只有一次成功。同 key 重试返回原回执，换操作者或变更载荷拒绝。每人每里程碑已有未恢复求助时，新 key 也不能重复创建。撤权后的读取和成功命令重放重新拒绝。

## 本地验证与范围

定向运行使用全新 owned PG16、真实 Identity 和师生浏览器。命令如下。

```bash
ZHIBAN_VERIFY_SUPPORT_ONLY=1 pnpm exec tsx scripts/zhiban-local/run-m6-catalog.ts --unified-trial --pbl-focus
pnpm exec vitest run tests/zhiban/pbl
pnpm exec tsc --noEmit --incremental false -p scripts/zhiban-local/tsconfig.pbl.json
```

专项宿主修正 unified schema 中漏装 account-opening 的历史接线。个人资料专项 loader 仍限定早期两项迁移，和当前完整参考不兼容；本次非服务型支持专项显式关闭该无关 API，普通启动继续原校验。附件扫描未参与本次无文件上传旅程，专项关闭新上传能力；旧扫描库已过期仍须运维更新。PBL、身份、内容库的固定参考和权限校验保留。

隔离 PG16 实际师生旅程已通过，结果见 [验收记录](evidence/pbl-learning-support/result.json)，界面见 [教师](evidence/pbl-learning-support/teacher.png) 与 [学生手机](evidence/pbl-learning-support/student.png)。正文输入／提交及刷新回读已通过。表单获得焦点时暂停自动刷新，离开未保存编辑时保留原提醒。类型检查、定向代码检查及 PBL 输入边界测试通过。3489已完成[三包3489统一交付](zhiban-v2-pbl-three-package-3489.md)，安装态PG18及实际入口范围见该文。本包的模型能力复用现有 Tutor；本次支持旅程使用教师实际回应，真实模型回答沿用原 Tutor 的既有验收范围。

学习变化、分级支持及研究评估已接续完成，见[三包3489统一交付](zhiban-v2-pbl-three-package-3489.md)。下一步转真实课程试点，建议 GPT-6.1 Sol / high。
