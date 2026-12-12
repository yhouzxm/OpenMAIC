# UI/UX Pro Max 使用与取舍记录

2026-12-02；本地知识库：/home/zxm/.codex/skills/ui-ux-pro-max。未调用在线设计服务，未上传课程／学生数据。用户已提供SKILL正文；同时读取本机文件，按实际双前端承载应用。

## 检索记录

| 查询／模式 | 实际返回 | 适用性与决定 |
|---|---|---|
| adult education learning platform minimal / --design-system | Product Demo + Features、AI-Native UI、紫色／青色、Inter | 不适用营销结构及典型AI风格；不持久化原结果作为正式系统，按规范收窄重查一次 |
| education dashboard accessible minimal / --design-system | Hero + Features + CTA；Minimalism & Swiss Style；黑金色；Fira Code／Fira Sans | 采纳简洁、网格、功能性、高对比、少效果原则；排除营销结构、黑金配色、代码标题字体和外链字体。最终蓝白及中文字体来自既有产品和用户约束 |
| error summary validation / --domain ux | Focusable Error Summary、Preserve Input After Failed Submit、Premature Validation | 采纳提交后可聚焦摘要＋字段链接、保留输入、避免过早报错 |
| keyboard focus modal / --domain ux | Focus States、Modal Dialog Focus、Focus Not Obscured Enhanced | 采纳可见焦点、原生dialog与返回焦点；增强AAA项不冒充AA硬要求 |
| streaming loading feedback / --stack nextjs | loading.tsx、Suspense、next/image；库注明Next16.2 | 仅用于原生Next区域的方向参考；当前Next16.3.3及智伴DOM宿主需分别确认，不机械应用“全部img换Image” |
| readable paragraph line length / --domain ux（本轮设计上下文） | 65–75字符、手机16px、足够行高 | 手机16px与阅读层级采纳；用户明确学习安排铺满容器，因此不在该组件使用字符宽度上限。独立文章阅读器才评估阅读宽度 |

## 应用与排除

- 没有空搜索冒充命中；前两次整站设计检索都不完全适合，已记录排除部分，未把自动生成稿直接当最终设计。
- MASTER与tokens是人工结合当前系统形成的提案，不冒充知识库原生生成值。未使用--force覆盖已存在MASTER。
- 色彩、侧栏、编号、字号均服从现有品牌与用户已确认要求；字体是系统中文栈，不安装Fira／Inter新依赖。
- 为学习任务提供渐进披露、稳定回执和恢复，不将AI聊天或营销Hero作为全站默认首页。
- 诊断轮没有实施UI；知识库的“实现后检查”已转为明确验收标准，而不是宣称检查全站通过。

## 2026-12-12 教师教学工作区实施

本包沿既有 MASTER 和侧栏风格，不重建品牌。复用本地 UI/UX Pro Max 的触控尺寸建议，常用操作采用至少 44px 高度。首次较宽检索结果无关，缩小为触控查询后采用命中建议；配色、中文字体和低装饰方向继续以现有设计规范为准。

把频繁的待评分任务设为成绩区默认入口，把次要筛选收进可保持状态的展开区。模型不可用时保留手工讲义入口。目录同时说明草稿与学生可见版本，不把采用当作发布。新样式限定教师课程及教师课程列表范围；移动菜单、学生业务和原生播放器继续复用。

实施和实际验证边界见 [教师工作区交付记录](../../docs/v2/zhiban-teacher-workspace-2026-12-12.md)。
