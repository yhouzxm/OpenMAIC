(() => {
  window.zhibanPblStudy = async ({
    parent,
    moments,
    stagesNow,
    group,
    api,
    send,
    button,
    el,
    labelled,
    field,
    check,
    changed,
    reload,
    tenant,
    offering,
    hasOtherEdits,
  }) => {
    const expanded = (window.zhibanStudyExpanded ??= new Set());
    const details = el('details', undefined, 'pbl-study');
    details.append(el('summary', '干预效果与研究评估'));
    details.open = expanded.has(group);
    details.addEventListener('toggle', () => {
      if (details.isConnected) {
        if (details.open) expanded.add(group);
        else expanded.delete(group);
      }
    });
    parent.append(details);
    const selections = (window.zhibanStudySelections ??= new Map());
    let selection = selections.get(group) ?? null,
      after = null,
      notice = null;
    const blocked = (form = null) => {
      const other =
        hasOtherEdits?.() ||
        [...details.querySelectorAll('form[data-study-dirty]')].some((node) => node !== form);
      if (other) notice.textContent = '请先保存当前其他修改，再进行此操作。';
      return other;
    };
    const act = (title, work, parent) =>
      button(
        title,
        async () => {
          if (!blocked()) await work();
        },
        parent,
      );
    const stageNames = {
      PRE: '前测与自愿参与',
      ACTIVE: '教学支持进行中',
      POST: '后测',
      CLOSED: '本轮已结束',
      CANCELLED: '本轮已取消',
    };
    const armNames = { SUPPORT: '支持组', USUAL: '常规支持组' };
    const select = (host, title, choices, value) => {
      const input = el('select');
      input.setAttribute('aria-label', title);
      for (const [id, text] of choices) {
        const option = el('option', text);
        option.value = id;
        input.append(option);
      }
      if (value !== undefined) input.value = value;
      return labelled(host, title, input);
    };
    const save = (form, title, command) => {
      form.oninput = () => {
        form.dataset.studyDirty = 'true';
        changed(true);
      };
      const submit = button(title, async () => {
        if (blocked(form) || !form.reportValidity()) return;
        const payload = command();
        const result = await send(payload);
        if (payload.type === 'CREATE_STUDY') selections.set(group, result.study);
        await reload();
      });
      const cancel = button('放弃研究表单修改', async () => {
        if (!confirm('确认放弃研究表单中尚未保存的输入？')) return;
        if (hasOtherEdits?.()) await render();
        else await reload();
      });
      cancel.hidden = true;
      form.addEventListener('input', () => {
        cancel.hidden = false;
      });
      form.append(submit, cancel);
      form.onsubmit = (e) => {
        e.preventDefault();
        submit.click();
      };
    };
    const table = (host, head, rows) => {
      const wrap = el('div', undefined, 'pbl-study-table'),
        t = el('table'),
        thead = el('thead'),
        tr = el('tr');
      for (const text of head) {
        const th = el('th', text);
        th.scope = 'col';
        tr.append(th);
      }
      thead.append(tr);
      t.append(thead);
      const body = el('tbody');
      for (const row of rows) {
        const r = el('tr');
        for (const value of row) r.append(el('td', String(value ?? '—')));
        body.append(r);
      }
      t.append(body);
      wrap.append(t);
      host.append(wrap);
    };
    const render = async () => {
      const data = await api(
        '?' +
          new URLSearchParams({
            kind: 'STUDY',
            group,
            ...(selection ? { study: selection } : {}),
            ...(after ? { after } : {}),
          }),
      );
      const host = el('section');
      details.replaceChildren(el('summary', '干预效果与研究评估'), host);
      notice = el('p', '', 'pbl-error');
      notice.setAttribute('role', 'alert');
      host.append(notice);
      if (data.restricted) {
        host.append(el('p', '当前没有可管理的研究轮次，课程学习与教学支持照常。'));
        return;
      }
      const axes = {
        GOAL: '恢复安排',
        CONTINUITY: '中断自述',
        RESUME: '恢复自述',
        ATTEMPT: '尝试说明',
        HELP: '主动求助',
        STRATEGY: '采用的策略版本、指导与复核',
        TEAM: '异步交接',
        TRANSFER: '迁移说明',
      };
      const conditions = {
        USUAL: '常规教学',
        SINGLE: '单角色',
        SEQUENCE: '多角色接续',
        PERSONAL: '个性化支持',
      };
      const teacher = data.mode === 'TEACHER',
        s = data.study;
      if (data.studies.length > 1) {
        const picker = select(
          host,
          '研究轮次',
          data.studies.map((row) => [row.id, row.title]),
          s?.id,
        );
        picker.onchange = () => {
          if (blocked()) {
            picker.value = s.id;
            return;
          }
          selection = picker.value;
          selections.set(group, selection);
          after = null;
          void render();
        };
      }
      if (teacher && (!s || ['CLOSED', 'CANCELLED'].includes(s.phase))) {
        const create = el('details');
        create.append(el('summary', '新建研究轮次'));
        host.append(create);
        const form = el('form');
        create.append(form);
        const title = labelled(form, '研究轮次名称', field('研究轮次名称', '', 'text'));
        title.required = true;
        title.maxLength = 120;
        const purpose = labelled(form, '研究目的', field('研究目的', '', 'textarea'));
        purpose.required = true;
        purpose.maxLength = 2000;
        const invitation = labelled(
          form,
          '参与说明',
          field(
            '参与说明',
            '将使用本轮问卷、共同作品、已发布评价与学习支持记录开展分析。自愿参与，可跳过或退出；退出后从后续研究分析和导出中排除。课程学习和教学支持照常进行。',
            'textarea',
          ),
        );
        invitation.required = true;
        invitation.maxLength = 2000;
        const instrument = labelled(
          form,
          '问卷名称、版本与来源',
          field('问卷名称、版本与来源', '学习应对自编问卷 v1', 'text'),
        );
        instrument.required = true;
        instrument.maxLength = 300;
        form.append(
          el('p', '前后测使用同一版题目，按1–5分作答；条目总分用于本轮观察性比较。', 'pbl-note'),
        );
        const plan = el('fieldset');
        form.append(plan);
        plan.append(
          el('legend', '本轮观察方案'),
          el(
            'p',
            '创建者为本轮负责人。选择观察口径，不自动改变分组或教学待遇。变更请另开一轮并重新征得同意。',
          ),
        );
        const version = labelled(plan, '方案版本', field('方案版本', 'v1'));
        const scope = labelled(
          plan,
          '纳入条件和样本范围',
          field('纳入条件和样本范围', '', 'textarea'),
        );
        const retention = labelled(
          plan,
          '数据保留及撤回处理',
          field('数据保留及撤回处理', '', 'textarea'),
        );
        const limits = labelled(
          plan,
          '分析方法、局限和成果边界',
          field('分析方法、局限和成果边界', '', 'textarea'),
        );
        for (const f of [version, scope, retention, limits]) f.required = true;
        const condition = select(plan, '观察条件', Object.entries(conditions));
        plan.append(el('p', '选取获准的观察维度（至少一项）'));
        const dimensions = Object.entries(axes).map(([k, v]) => [k, check(plan, v)]);
        const valid = () =>
          dimensions[0][1].setCustomValidity(
            dimensions.some(([, n]) => n.checked) ? '' : '请选择至少一项观察维度',
          );
        plan.addEventListener('change', valid);
        valid();
        const approved = check(plan, '已按获批方案核对研究范围、工具和授权条件');
        approved.required = true;
        const includeMoments = check(plan, '获批方案允许学员另行逐条捐赠即时自评（默认关闭）');
        const questions = el('div'),
          items = [];
        form.append(questions);
        let plus = null;
        const add = (text = '') => {
          const row = el('div', undefined, 'pbl-study-question'),
            prompt = field('题目内容', text);
          prompt.required = true;
          prompt.maxLength = 300;
          const reverse = check(row, '反向计分');
          const caption = el('label', '题目内容');
          caption.append(prompt);
          row.prepend(caption);
          questions.append(row);
          items.push({ row, prompt, reverse });
          const remove = el('button', '移除此题');
          remove.type = 'button';
          remove.onclick = () => {
            if (items.length === 1) {
              notice.textContent = '请至少保留一道题目。';
              return;
            }
            if (plus) plus.disabled = false;
            items.splice(
              items.findIndex((item) => item.row === row),
              1,
            );
            row.remove();
            changed(true);
          };
          row.append(remove);
          if (plus) plus.disabled = items.length >= 20;
        };
        for (const text of [
          '遇到困难时，我能把任务拆成可做的下一步。',
          '遇到卡点时，我知道如何获得学习帮助。',
          '收到反馈后，我愿意修改并再次尝试。',
        ])
          add(text);
        plus = el('button', '添加题目');
        plus.type = 'button';
        plus.onclick = () => {
          if (items.length < 20) {
            add();
            changed(true);
          }
        };
        form.append(plus);
        save(form, '创建研究轮次', () => ({
          type: 'CREATE_STUDY',
          ...(includeMoments.checked ? { moments: true } : {}),
          plan: {
            version: version.value,
            dimensions: dimensions.filter(([, n]) => n.checked).map(([k]) => k),
            condition: condition.value,
            scope: scope.value,
            retention: retention.value,
            limits: limits.value,
            approved: approved.checked,
          },
          id: group,
          revision: data.projectRevision,
          title: title.value,
          purpose: purpose.value,
          invitation: invitation.value,
          instrument: instrument.value,
          items: items.map((item, i) => ({
            id: 'q' + (i + 1),
            prompt: item.prompt.value,
            reverse: item.reverse.checked,
          })),
        }));
      }
      if (!s) {
        host.append(el('p', teacher ? '尚未建立研究轮次。' : '本项目暂无研究邀请。', 'pbl-note'));
        return;
      }
      host.append(
        el('h3', s.title),
        el('p', stageNames[s.phase], 'pbl-study-phase'),
        el('p', s.purpose),
        el('p', s.invitation, 'pbl-note'),
        el('p', s.instrument, 'pbl-note'),
      );
      if (s.moments)
        host.append(
          el(
            'p',
            '即时自评需在参与研究后逐条自愿分享。只按环节汇总把握、心情和难度，退出后排除。不分享也能继续学习和参加其他环节。',
          ),
        );
      if (teacher && data.scaleCheck) {
        const check = el('details');
        check.append(
          el('summary', '问卷质量核查 · 仅限本轮自愿参与数据'),
          el(
            'p',
            s.instrument +
              ' · ' +
              s.items.length +
              ' 题 · 反向计分 ' +
              s.items.filter((i) => i.reverse).length +
              ' 题',
          ),
          el(
            'p',
            '各阶段每人取最后一份完整回答，退出后排除。少于 5 人不展示；单题、恒定题项或总分无变异时不计算内部一致性。',
          ),
        );
        for (const [wave, title] of [
          ['pre', '前测'],
          ['post', '后测'],
        ]) {
          const r = data.scaleCheck[wave];
          check.append(
            el(
              'p',
              title +
                ' · ' +
                (r
                  ? r.n +
                    ' 份完整问卷 · 恒定题项 ' +
                    r.constant +
                    ' · Cronbach α ' +
                    (r.alpha ?? '不可估计')
                  : '未达到展示条件'),
            ),
          );
        }
        check.append(
          el(
            'p',
            '仅作探索性核对。解释前请确认量表适用于本群体且题项测量同一构念。内部一致性不能证明量表效度或教学成效，不包含普通课程 EMA。',
          ),
        );
        host.append(check);
      }
      if (teacher && data.moments) {
        host.append(
          el('h4', '即时自评 · 分阶段描述'),
          el(
            'p',
            '每人每阶段取最后一份分享，至少 5 人才显示均值。不同阶段人员可能不同，不作干预因果判断。',
          ),
        );
        for (const r of data.moments)
          host.append(
            el(
              'p',
              stagesNow[r.stage] +
                ' · ' +
                (r.n
                  ? r.n +
                    ' / ' +
                    data.participants +
                    ' 名在组参与者 · 把握 ' +
                    r.confidence +
                    ' · 心情 ' +
                    r.mood +
                    ' · 难度 ' +
                    r.difficulty
                  : '未达到展示条件'),
            ),
          );
        const pair = data.pairedMoments;
        host.append(
          el(
            'p',
            pair
              ? `同人配对 ${pair.n} 份 · 反馈阶段末次减开始阶段首次，平均变化为把握 ${pair.confidence}、心情 ${pair.mood}、难度 ${pair.difficulty}。仅描述自愿分享样本。`
              : '开始与反馈阶段同人配对未达到展示条件。',
          ),
        );
      }
      if (s.plan) {
        const p = s.plan;
        host.append(
          el('h4', '方案 ' + p.version + ' · ' + conditions[p.condition]),
          el('p', p.scope),
          el('p', '观察内容 · ' + p.dimensions.map((k) => axes[k]).join('、')),
          el('p', p.retention),
          el('p', p.limits),
          el('p', '不包含私人对话、求助正文和作品原文。未观察到的项目留空，不能据此推断个人能力。'),
        );
        if (teacher)
          host.append(
            el(
              'p',
              '导出字段 · ' +
                p.dimensions.map((k) => k + ' ' + axes[k]).join('，') +
                '。计数按本人事件，策略按采用顺序记录。指导按成功生成步数区分，复核按人工记录。',
            ),
          );
      }
      if (teacher) {
        if (s.phase === 'PRE') {
          const form = el('form');
          host.append(form);
          const arm = select(
            form,
            '本小组的研究安排',
            Object.entries(armNames),
            data.arm?.arm ?? 'SUPPORT',
          );
          form.append(
            el(
              'p',
              data.arm?.current ? '当前小组名单已核对。' : '请核对当前小组名单后保存安排。',
              'pbl-note',
            ),
          );
          save(form, '保存本组研究安排', () => ({
            type: 'SET_STUDY_ARM',
            id: group,
            study: s.id,
            revision: s.revision,
            arm: arm.value,
          }));
        }
        const phases = {
          PRE: ['ACTIVE', '开始教学支持阶段'],
          ACTIVE: ['POST', '开放后测'],
          POST: ['CLOSED', '结束本轮研究'],
        };
        if (phases[s.phase])
          act(
            phases[s.phase][1],
            async () => {
              if (!confirm('进入下一阶段后，上一阶段的问卷将停止写入。确认继续？')) return;
              await send({
                type: 'SET_STUDY_PHASE',
                id: group,
                study: s.id,
                revision: s.revision,
                phase: phases[s.phase][0],
              });
              await reload();
            },
            host,
          );
        if (!['CLOSED', 'CANCELLED'].includes(s.phase))
          act(
            '取消本轮研究',
            async () => {
              if (!confirm('确认取消本轮研究？本轮问卷将停止写入。')) return;
              await send({
                type: 'SET_STUDY_PHASE',
                id: group,
                study: s.id,
                revision: s.revision,
                phase: 'CANCELLED',
              });
              await reload();
            },
            host,
          );
        host.append(
          el('p', '统计时点 ' + new Date(data.asOf).toLocaleString('zh-CN'), 'pbl-note'),
          el('h4', '当前研究数据'),
          el(
            'p',
            `自愿参与 ${data.consented} 人，明确拒绝 ${data.declined} 人，已退出 ${data.withdrawn} 人。下表人数已排除退出者。`,
            'pbl-note',
          ),
        );
        table(
          host,
          [
            '研究安排',
            '人数／小组数',
            '前测／后测',
            '配对人数',
            '仅前测／仅后测／两次均缺',
            '配对均值前／后',
            '平均变化',
            '有共同作品人数',
            '待发布评价',
            '有支持记录',
            '名单变动',
            '期间教务退班',
          ],
          data.summary.map((row) => [
            armNames[row.arm],
            `${row.participants}／${row.clusters}`,
            `${row.pre}／${row.post}`,
            row.paired,
            `${row.preOnly}／${row.postOnly}／${row.neither}`,
            `${row.meanPre ?? '—'}／${row.meanPost ?? '—'}`,
            row.meanChange,
            row.submitted,
            row.awaitingGrade,
            row.observedSupport,
            row.membershipChanged,
            row.courseWithdrawn,
          ]),
        );
        const [support, usual] = data.summary;
        const difference =
          support.meanChange === null || usual.meanChange === null
            ? null
            : Math.round((support.meanChange - usual.meanChange) * 100) / 100;
        host.append(
          el(
            'p',
            difference === null
              ? '配对样本尚不齐，暂无法比较两组变化。'
              : `两组平均变化之差为 ${difference} 分。`,
            'pbl-note',
          ),
          el(
            'p',
            '按原分组进行观察性比较。缺测不计零分；支持记录包括采用支持意向或教师回应，需结合实际教学过程解释。',
            'pbl-note',
          ),
        );
        table(
          host,
          ['研究编号', '安排', '前测', '后测', '后续作品', '前次／后续公开评分'],
          data.rows.map((row) => [
            row.code,
            armNames[row.arm],
            row.pre,
            row.post,
            row.submitted ? '已提交' : '未见提交',
            `${row.firstScore ?? '—'}／${row.latestScore ?? '—'}`,
          ]),
        );
        if (after)
          act(
            '返回首批研究记录',
            () => {
              after = null;
              return render();
            },
            host,
          );
        if (data.next)
          act(
            '下一批研究记录',
            () => {
              after = data.next;
              return render();
            },
            host,
          );
        const review = el('form');
        host.append(review);
        const message = labelled(
          review,
          '评估说明与教学改进',
          field('评估说明与教学改进', '', 'textarea'),
        );
        message.required = true;
        message.maxLength = 2000;
        if (data.review)
          host.append(
            el(
              'p',
              (data.review.stale ? '数据已变化，原评估需复核：' : '已保存评估：') +
                data.review.message,
              'pbl-note',
            ),
          );
        save(review, '保存研究评估', () => ({
          type: 'REVIEW_STUDY',
          id: group,
          study: s.id,
          revision: s.revision,
          datasetDigest: data.datasetDigest,
          message: message.value,
        }));
        if (s.phase !== 'CANCELLED' && data.review && !data.review.stale)
          act(
            '导出去标识研究数据',
            async () => {
              const result = await send({
                type: 'EXPORT_STUDY',
                id: group,
                study: s.id,
                revision: s.revision,
                datasetDigest: data.datasetDigest,
              });
              const url = URL.createObjectURL(
                  new Blob([result.download.text], { type: 'text/csv;charset=utf-8' }),
                ),
                link = el('a');
              link.href = url;
              link.download = result.download.name;
              link.click();
              setTimeout(() => URL.revokeObjectURL(url), 1000);
              await reload();
            },
            host,
          );
      } else {
        const p = data.participant;
        if (p.withdrawn) {
          host.append(el('p', '你已退出本轮研究，后续分析与导出将排除你的记录。'));
          return;
        }
        if (p.declined) {
          host.append(el('p', '本轮已选择不参加。课程学习和求助照常。'));
          return;
        }
        if (!p.consented) {
          if (data.arm)
            host.append(el('p', '本小组研究安排 ' + armNames[data.arm.arm], 'pbl-note'));
          if (p.canJoin) {
            const form = el('form');
            host.append(form);
            act(
              '本轮不参加',
              async () => {
                if (!confirm('确认本轮不参加？不影响教学支持。')) return;
                await send({
                  type: 'STUDY_DECLINE',
                  id: group,
                  study: s.id,
                  revision: s.phaseRevision,
                  armRevision: data.arm.revision,
                });
                await reload();
              },
              host,
            );
            const consent = check(form, '我已阅读参与说明，自愿参加本轮研究');
            consent.required = true;
            save(form, '自愿参加', () => ({
              type: 'STUDY_CONSENT',
              id: group,
              study: s.id,
              revision: s.phaseRevision,
              armRevision: data.arm.revision,
            }));
          } else host.append(el('p', '可以继续课程学习；本轮当前未开放新的参与登记。', 'pbl-note'));
          return;
        }
        host.append(
          el('p', '本轮研究编号：' + p.code, 'pbl-note'),
          el('p', '原研究安排 ' + armNames[p.assignedArm], 'pbl-note'),
        );
        if (p.canAnswer && p.canShare && s.moments && s.phase === 'ACTIVE') {
          const candidates =
            moments?.rows.filter(
              (r) => r.ratings && r.at >= Number(p.activeAt) && !p.shared.includes(r.id),
            ) ?? [];
          if (candidates.length) {
            const picker = select(
              host,
              '自愿分享单次自评',
              candidates.map((r) => [
                r.id,
                new Date(r.at).toLocaleString() +
                  ' · ' +
                  stagesNow[r.stage] +
                  ' · 把握 ' +
                  r.ratings.confidence +
                  ' / 心情 ' +
                  r.ratings.mood +
                  ' / 难度 ' +
                  r.ratings.difficulty,
              ]),
              candidates[0].id,
            );
            act(
              '仅分享所选自评',
              async () => {
                if (!confirm('确认将本条自评用于本轮研究汇总？可退出研究，不影响教学。')) return;
                await send({
                  type: 'STUDY_MOMENT',
                  confirmed: true,
                  id: group,
                  study: s.id,
                  sample: picker.value,
                  revision: p.revision,
                });
                await reload();
              },
              host,
            );
          }
          if (p.shared.length)
            host.append(el('p', '已自愿分享 ' + p.shared.length + ' 条即时自评。'));
        }
        if (p.canAnswer && ['PRE', 'POST'].includes(s.phase)) {
          const form = el('form');
          host.append(form);
          const saved = p.answers.filter((row) => row.stage === s.phase).at(-1),
            inputs = {};
          for (const item of s.items) {
            const input = select(
              form,
              item.prompt,
              [
                ['', '请选择'],
                ['1', '1 · 很不符合'],
                ['2', '2 · 不太符合'],
                ['3', '3 · 一般'],
                ['4', '4 · 比较符合'],
                ['5', '5 · 很符合'],
              ],
              saved?.answers[item.id] ?? '',
            );
            input.required = true;
            inputs[item.id] = input;
          }
          save(form, s.phase === 'PRE' ? '保存前测' : '保存后测', () => ({
            type: 'STUDY_SURVEY',
            id: group,
            study: s.id,
            revision: p.revision,
            stage: s.phase,
            answers: Object.fromEntries(
              Object.entries(inputs).map(([id, input]) => [id, Number(input.value)]),
            ),
          }));
        }
        for (const stage of ['PRE', 'POST']) {
          const record = p.answers.filter((row) => row.stage === stage).at(-1);
          host.append(
            el(
              'p',
              `${stage === 'PRE' ? '前测' : '后测'}：${record ? '已保存，总分 ' + record.total : '尚未填写'}`,
              'pbl-note',
            ),
          );
        }
        act(
          '退出本轮研究',
          async () => {
            if (!confirm('确认退出？后续研究分析与导出将排除你的记录。')) return;
            await send({ type: 'STUDY_WITHDRAW', id: group, study: s.id, revision: p.revision });
            await reload();
          },
          host,
        );
        const manage = el('a', '单独管理本轮研究参与');
        manage.href =
          '/zhiban/research?' + new URLSearchParams({ tenant, offering, group, study: s.id });
        host.append(manage);
      }
    };
    await render();
  };
})();
