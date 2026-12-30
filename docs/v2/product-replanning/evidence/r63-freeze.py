"""Reproduce the scoped release ledger from the original inventory. No live records."""
import csv
import hashlib
import json
from collections import Counter
from pathlib import Path

root = Path(__file__).resolve().parent.parent
assets = json.loads((root / 'feature-inventory.json').read_text())
items = {x['id']: x for x in assets['assets'] + assets['candidates']}
assert len(items) == 136
groups = [
 ('F01 F02 F03 F04 F05 F06 F07 F08 F67 F68 F69', '核对空间与角色后进入工作台', '重新登录核验当前身份和授权，失效时停止', '仅开户异常、授权变更需管理人员处理'),
 ('F09 F10 F11 F12', '预览名单和任教范围后进入课程', '先核对导入结果与班级关联，再决定重试', '按批次处理冲突，不逐课重录'),
 ('F13 F14 F15 F16 F17 L1 L2 L3 L4 L5 L6 L7 L8 N1 N7 A1 A2 A12', '返回原章节继续学习或查看回执', '重新读取本学号计划、草稿与已交版本', '学生自助，教师不代排个人计划'),
 ('F19 F20 F21 F22 F23 F24 F25 F26 N3 N5 T7', '核对固定版本，审核后发布或保存模板', '从原章草稿或生成任务恢复，冲突先重读', '教师审核来源与采用结果，不重复生成'),
 ('F27 F28 F29 F30 F54 F55 A3 A4 A5 A6', '核对原文后回活动，必要时转教师', '重新核对授权和固定版本，不自动重发模型请求', '教师只接手明确转介与资料纠错'),
 ('F31 F32 F33 F34 F35 F36 F37 F38', '回到当前场景，按需提交实验或查看课堂结果', '重读派发、场景和报告状态，未确认不重交', '教师核对实验或共享结果，不重复派发'),
 ('F39 F40 F41 F42 F43 F44 T1 T6', '核对回执和已公布反馈，允许时重交', '按提交版本重查成绩状态，冲突禁止覆盖', '正式评价按授权审核，AI 建议不自动生效'),
 ('F46 F51 A7 A8 A9 A10 A11 N2 T8 T9', '按目标复练或返回章节安排补讲', '重新核对目标、练习轮次或复盘版本', '只复核共性问题和需要人工判断的差异'),
 ('F47 F48 F49 F50 F52 F59 F60 T2 T3 T4 T5 S1 S2 S3 S4 S5 S6 S7 S8 S9 S10 L9 A13', '核对记录、后续提交与求助状态后人工复核', '按当前任教和行政班权限刷新，先查回执再联系', '只跟进未结事项，避免重复提醒'),
 ('F18 F56 F57 F58 F63 P1 P2 P3 P4 P5 P6 P7 P8 P9 P10 N6', '查看交接与反馈，确认当前作品并独立迁移', '按当前成员关系重读小组版本，导师不可用时手工继续', '教师审核贡献和提交，不按 AI 次数评分'),
 ('F53 F61 F62', '按同意范围复核或退出研究，回到正常学习', '重查同意和退出状态，不恢复已撤销授权', '研究独立实施，不给普通教学增加必填调查'),
 ('F45 F70 G1 G2 G3 G4 G5 G6 G7 G8 N4', '核对本人作品、材料版本与证明状态', '按当前学号和授权重读，失效分享不恢复', '仅纠正或制度审批需人工核对'),
 ('F64 F65', '由运维复核安装与恢复证据', '按版本化备份和对应迁移合同恢复', '不交由教师操作'),
 ('F66', '保留兼容中转与直接链接', '回到课程选择并核对空间', '待核对旧书签，不新增入口'),
]
flows = {key: row[1:] for row in groups for key in row[0].split()}
assert flows.keys()==items.keys(), flows.keys()^items.keys()
assert sum(len(row[0].split()) for row in groups)==len(items)
labels={'KEEP':'保留','IMPROVE':'完善','MERGE':'整合','ADD':'保留','REUSE':'原生复用','DEFER':'延后','REMOVE_CANDIDATE':'候选废弃'}
counts=Counter()
stages=Counter()
path=root/'evidence/r63-assets.csv'
with path.open('w',encoding='utf-8-sig',newline='') as f:
    out=csv.writer(f)
    out.writerow('编号 名称 原阶段 取舍 冻结结论 使用者 原场景 入口 前置授权 已验结果与边界 下一站 恢复办法 重叠核对 教师负担控制目标 原生等价核对 专项证据 余项'.split())
    for key,x in items.items():
        d=x['delivery']
        stage='R2' if key=='F65' else x['milestone']
        stages[stage]+=1
        decision=labels[x['action']]
        # The old REUSE action also covers local Zhiban domains.
        if decision=='原生复用' and key not in 'F21 F22 F23 F24 F25 F26 F28 F32 F33 F34 F35 F56 F63 F70 A3 P3 N5'.split():
            decision='整合'
        evidence=d.get('evidenceFile')
        if key=='F66':
            state='仅登记兼容入口'
        else:
            assert (root/evidence).is_file(),key
            if d['state']=='FULL_COMPLETE':
                assert d['verification'] in ('LOCAL_VERIFIED','INTEGRATION_VERIFIED')
                state='限定范围冻结'
            else:
                state='不冻结'
                decision='完善' if key=='P6' else '延后'
        counts[state]+=1
        next_step,recover,work=flows[key]
        row=[key,x['name'],stage,decision,state,x['audience'],x['scenario'],x['route'],x['technical']['authorization'],d['delta'],next_step,recover,x['overlap'],work,x['technical']['openmaic'],evidence or '待兼容核对',d['remaining']]
        out.writerow([' / '.join(v) if isinstance(v,list) else v for v in row])
assert [stages['R'+str(i)] for i in range(1,7)]==[27,36,18,22,17,15]
print(stages,counts)
print(hashlib.sha256(path.read_bytes()).hexdigest())

review = assets['implementation']['r63Review']
excluded = {k for k,v in items.items() if k!='F66' and v['delivery']['state']!='FULL_COMPLETE'}
external = {'F07','L9','F62','F65'}
assert excluded == set(review['unfrozen'])
assert review['baseline']==135 and review['compatibilityOnly']==['F66']
assert counts['限定范围冻结']==review['scopedCandidates']==135-len(excluded)
assert external <= excluded <= external | {'P6'}
if 'P6' not in excluded:
    log=(root/'evidence/p6-final-checks.txt').read_text().split('[PG18 FINAL]')
    assert len(log)==2
    lines=log[1].splitlines()
    pairs=['CONCEPT SUBJECT COACH','DIRECTION PROJECT SUBJECT','VERIFY COACH REVIEW',
           'QUALITY REVIEW COACH','TIME PLANNER PROJECT','TEAM PEER SUPPORT','HELP SUPPORT PROJECT']
    routes=[line for line in lines if line.startswith('ROUTE ')]
    assert len(routes)==len(pairs)
    for spec,row in zip(pairs,routes):
        name,*roles=spec.split()
        assert row.startswith('ROUTE '+name+' ')
        steps=json.loads(row.split(' ',2)[2])
        assert [s[0] for s in steps]==roles
        assert all(s[1:3]==['AI','glm-5.3'] and s[3]>0 and s[4:]==[1,bool(i),None,None] for i,s in enumerate(steps))
    assert {'BUDGET LIMIT','CANCEL true 0','PG18 exit 0'} <= set(lines)
    assert any(x.startswith('Guidance SUBJECT AI glm-5.3 ') and x.endswith(' 1 false') for x in lines)
    assert all(name+' exit 0' in lines for name in ('pg16','test','lint','ts','browser'))
    assert review['r7']=='IA_ONLY'
else:
    assert review['r7']=='PAUSED'
