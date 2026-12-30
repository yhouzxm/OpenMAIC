"""从冻结台账导出导航索引。仅描述设计归属，实际可见性由原应用决定。"""
import csv
from pathlib import Path
from collections import Counter

here = Path(__file__).resolve().parent
groups = {
    '入口 / 身份与个人设置': 'F01 F06 F07 F27 F69 N1 N7',
    '机构 / 成员与教务': 'F04 F05 F08 F09 F10 F11 F12 F67',
    '平台 / 授权与运维': 'F02 F03 F64 F65 F68',
    '学习 / 首页与计划': 'F13 F17 L1 L2 L3 L4 L5 L6 L8 A1 A2 A12',
    '学习 / 原章、活动与作答': 'F14 F15 F16 F18 F39 F70 L7 N4 N6',
    '学习 / 辅导与复练': 'F49 F51 F54 F55 A3 A4 A5 A6 A7 A8 A9 A10 A11 N2',
    '学习 / 成果与证明': 'F45 G1 G2 G3 G4 G5 G6 G7 G8',
    '课程 / 项目实践': 'F56 F57 F58 F59 F63 P1 P2 P3 P4 P5 P6 P7 P8 P9 P10',
    '课程 / 课堂与实验': 'F31 F32 F33 F34 F35 F36 F37 F38',
    '教学 / 工作台与评价': 'F40 F41 F42 F43 F44 T1 T6',
    '教学 / 原章备课与发布': 'F19 F20 F21 F22 F23 F24 F25 F26 F28 F29 F30 N3 N5 T7',
    '教学 / 学习分析与复盘': 'F46 F52 F53 F60 S1 S2 S3 S4 S9 S10 T8 T9',
    '支持 / 求助与跟进': 'F47 F48 F50 L9 A13 S5 S6 S7 S8 T4 T5',
    '班主任 / 按岗授权': 'T2 T3',
    '研究 / 独立授权': 'F61 F62',
    '兼容 / 保留原深链': 'F66',
}
with (here/'../../product-replanning/evidence/r63-assets.csv').open(encoding='utf-8-sig') as src:
    rows = list(csv.reader(src))[1:]
assert Counter(x for g in groups.values() for x in g.split()) == Counter(r[0] for r in rows)
assert len({r[0] for r in rows}) == len(rows) == 136
with (here/'navigation.csv').open('w',encoding='utf-8-sig',newline='') as dest:
    out=csv.writer(dest,lineterminator='\n')
    out.writerow(['主归属（非授权）','编号','名称','技术范围','角色','原入口','授权边界','返回或恢复','证据'])
    for group,ids in groups.items():
        for row in rows:
            if row[0] in ids.split():
                out.writerow([group]+[row[i] for i in [0,1,4,5,7,8,11,15]])
