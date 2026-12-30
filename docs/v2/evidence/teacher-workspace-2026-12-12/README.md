# 教师工作区定向验收

本目录为本机 PG18 隔离安装的专用验收样本，不是 3489 真实课程。截图使用验收账号，不含真实学生资料。AI 生成结果使用明确标注的已完成结果测试样本；没有调用真实模型。数据库读写、采用发布与评分发布走实际宿主接口。

## 浏览器截图

| 工作区 | 桌面 1366px | 手机 375px |
|---|---|---|
| 待评分 | [桌面](queue-1366.png) | [手机](queue-375.png) |
| 单项成绩 | [桌面](gradebook-1366.png) | [手机](gradebook-375.png) |
| AI 备课 | [桌面](preparation-1366.png) | [手机](preparation-375.png) |
| 课堂新建 | [桌面](classroom-1366.png) | [手机](classroom-375.png) |
| 课程活动 | [桌面](statistics-1366.png) | [手机](statistics-375.png) |
| 待跟进 | [桌面](followups-1366.png) | [手机](followups-375.png) |
| 跟进记录 | [桌面](cases-1366.png) | [手机](cases-375.png) |
| 目标复盘空态 | [桌面](objectives-1366.png) | [手机](objectives-375.png) |

章节旅程另见 [目标章备课](teacher-chapter-preparation.png)、[草稿审核](teacher-resource-review.png)、[发布后原章](teacher-published-chapter.png)、[学生已发布正文](student-published-lecture.png)。

## 重复验证

使用本机已有 PG18 工具链执行 `verify-install --side-by-side --teacher-workspace`。命令经过 `scripts/zhiban-deploy/run-production-tool.cjs` 运行，PG 工具路径由 `ZHIBAN_PG18_BIN` 和本机运行库设置指定。该入口创建并清理隔离安装，不连接 3489。

可用 `ZHIBAN_TEACHER_WORKSPACE_SCREENSHOTS` 指定教师工作区截图路径，用 `ZHIBAN_COURSE_SCREENSHOTS` 指定章节旅程截图路径。

通过项包括章节草稿与学生可见版本隔离、原章返回、作品评分与正式发布、移动按钮尺寸、各分析页签，以及全局成绩旧入口和刷新后筛选展开状态。结果记录见同目录文本日志。

3489 已备份升级。学生与责任教师本人登录的实际入口验收均通过，见 [实际入口记录](live-3489/README.md)。未以隔离验证替代真实模型生成或真实课程发布签收。
