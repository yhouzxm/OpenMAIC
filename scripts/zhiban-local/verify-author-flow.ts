import assert from 'node:assert/strict';
import { expect } from '@playwright/test';
import { v7 } from 'uuid';
import type { prepareTrial } from './prepare-trial';
type Shared = Parameters<typeof prepareTrial>[0];
type Unit = { id: string; title: string; kind: string; target: string };
type Outline = { revision: string; chapters: { id: string; title: string; units: Unit[] }[] };
export async function verifyAuthorFlow(
  input: Shared & { trial: Awaited<ReturnType<typeof prepareTrial>> },
) {
  const { admin, browser, actors, http, tenant, origin, trial, record } = input;
  const [teacher, student] = actors;
  const base = `/api/zhiban/learning/${tenant}/offerings/${trial.offeringId}`,
    outline = base + '/outline';
  const read = async () => {
    const r = await http(outline, teacher);
    assert.equal(r.status, 200);
    return r.json as Outline;
  };
  const current = await read(),
    chapterId = current.chapters[0].id;
  const course = (
    await admin.query(
      'SELECT course_id FROM zhiban_academic.offerings WHERE tenant_id=$1 AND id=$2',
      [tenant, trial.offeringId],
    )
  ).rows[0].course_id;
  const home = `${origin}/zhiban/teacher/courses/${course}?space=${tenant}&offering=${trial.offeringId}`;
  const tc = await browser.newContext(),
    sc = await browser.newContext();
  for (const [context, actor] of [
    [tc, teacher],
    [sc, student],
  ] as const)
    await context.addCookies([
      {
        name: actor.cookie!.split('=')[0],
        value: actor.cookie!.split('=').slice(1).join('='),
        url: origin,
        httpOnly: true,
        secure: true,
        sameSite: 'Strict',
      },
    ]);
  try {
    const page = await tc.newPage(),
      sp = await sc.newPage();
    await page.goto(home);
    await page.getByRole('button', { name: '编辑课程结构', exact: true }).click();
    await page.getByLabel('编辑章节 1 名称', { exact: true }).click();
    await page.getByLabel('章节 1 名称', { exact: true }).fill('第一章 · 连贯备课');
    const chapter = () =>
      page
        .locator('.outline-chapter')
        .filter({ has: page.getByLabel('章节 1 名称', { exact: true }) });
    await chapter()
      .getByRole('button', { name: /添加活动/ })
      .click();
    await expect(page.getByRole('status').filter({ hasText: '请先保存目录草稿' })).toBeVisible();
    assert.equal(page.url(), home);
    await page.getByRole('button', { name: '保存目录草稿', exact: true }).click();
    await expect(page.getByRole('status').filter({ hasText: '目录已保存' })).toBeVisible();
    await chapter().getByLabel('新增学习活动', { exact: true }).fill('连贯备课：设备检查讲义');
    await chapter()
      .getByRole('button', { name: /添加活动/ })
      .click();
    await expect(page.getByRole('textbox', { name: '内容标题', exact: true })).toHaveValue(
      '连贯备课：设备检查讲义',
    );
    const lectureBody = page.getByRole('textbox', { name: '正文', exact: true });
    await expect(page.getByLabel('PNG 文件', { exact: true })).not.toBeVisible();
    const rich = await page.getByRole('button', { name: '小标题', exact: true }).isVisible();
    if (rich) {
      await lectureBody.pressSequentially('Safety');
      await page.getByRole('button', { name: '小标题', exact: true }).click();
      await expect(lectureBody.locator('h2')).toHaveText('Safety');
      await lectureBody.press('End');
      await lectureBody.press('Enter');
      await page.getByRole('button', { name: '段落', exact: true }).click();
      await page.getByRole('button', { name: '粗体', exact: true }).click();
      await lectureBody.pressSequentially('Power off');
      await lectureBody.press('Enter');
      await page.getByRole('button', { name: '项目符号列表', exact: true }).click();
      await lectureBody.pressSequentially('Check guards');
      const pendingChooser = page.waitForEvent('filechooser');
      await page.getByRole('button', { name: '插入图片', exact: true }).click();
      const chooser = await pendingChooser;
      await chooser.setFiles({
        name: 'equipment.png',
        mimeType: 'image/png',
        buffer: Buffer.from(
          'iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAIAAAB7QOjdAAAADUlEQVR4nGP4zwAE/wEHAAH/4iOeWQAAAABJRU5ErkJggg==',
          'base64',
        ),
      });
      await expect(lectureBody.getByRole('img', { name: 'equipment.png' })).toBeVisible();
      await page.getByRole('button', { name: 'HTML 源码', exact: true }).click();
      const dialog = page.getByRole('dialog', { name: '编辑 HTML 源码' });
      const source = dialog.getByRole('textbox', { name: 'HTML 源码' });
      const apply = dialog.getByRole('button', { name: '应用源码' });
      const original = await source.inputValue();
      assert.match(original, /<h2>Safety<\/h2>/);
      await source.fill(original + '<script>alert(1)</script>');
      await apply.click();
      await expect(dialog.getByRole('alert')).toContainText('不支持标签');
      const long = Array.from(
        { length: 85 },
        (_, index) => `<p>第 ${index} 段 ${'长期保存验证。'.repeat(18)}😀</p>`,
      ).join('');
      await source.fill(
        original +
          '<h3 style="text-align:center">Inspection</h3><table><tr><td>Teacher</td></tr></table>' +
          long +
          '<h3>长文末尾标记</h3><p>跨<strong>格式</strong>匹配</p>',
      );
      await apply.click();
      await expect(dialog).not.toBeVisible();
      await expect(lectureBody.locator('table td')).toHaveText('Teacher');
      await expect(lectureBody.getByText('长文末尾标记', { exact: true })).toBeVisible();
      const navigation = page.getByRole('region', { name: '整篇讲义导航' });
      const query = navigation.getByRole('searchbox', { name: '正文查找' });
      await query.fill('跨格式匹配');
      await expect(navigation.locator('output')).toHaveText('找到 1 处');
      await query.press('Enter');
      await expect(navigation.locator('output')).toHaveText('1 / 1');
    } else {
      await lectureBody.fill('课堂准备：断电检查。\n再确认防护装置。');
    }
    await expect(page.getByRole('link', { name: '返回原章节并加入目录' })).toHaveCount(0);
    await page.getByRole('button', { name: '保存并加入章节', exact: true }).click();
    await expect(page.getByRole('dialog', { name: '新建图文内容' })).not.toBeVisible();
    await expect(
      page.getByRole('status').filter({ hasText: '图文草稿已保存并加入本章' }),
    ).toBeVisible();
    const editLecture = () =>
      chapter().getByRole('button', { name: '编辑正文', exact: true }).click();
    const lectureDialog = page.getByRole('dialog', { name: '编辑正文', exact: true });
    await editLecture();
    await expect(lectureDialog).toBeVisible();
    assert.equal(new URL(page.url()).pathname, new URL(home).pathname);
    await expect(page.getByRole('button', { name: '发布保存版本', exact: true })).toBeEnabled();
    await page.reload();
    await editLecture();
    let draftImage: string | null = null;
    if (rich) {
      await expect(lectureBody.locator('h2')).toHaveText('Safety');
      await expect(lectureBody.locator('strong').first()).toHaveText('Power off');
      await expect(lectureBody.getByRole('heading', { name: 'Inspection', exact: true })).toHaveCSS(
        'text-align',
        'center',
      );
      await expect(lectureBody.locator('table td')).toHaveText('Teacher');
      await expect(lectureBody.getByText('长文末尾标记', { exact: true })).toBeVisible();
      await expect(lectureBody.locator('ul li')).toContainText('Check guards');
      await expect(lectureBody.getByRole('img', { name: 'equipment.png' })).toHaveJSProperty(
        'naturalWidth',
        2,
      );
      draftImage = await lectureBody
        .getByRole('img', { name: 'equipment.png' })
        .getAttribute('src');
      await page.getByRole('button', { name: '添加页面', exact: true }).click();
      await page.getByRole('button', { name: 'HTML 源码', exact: true }).click();
      const dialog = page.getByRole('dialog', { name: '编辑 HTML 源码' });
      await dialog
        .getByRole('textbox', { name: 'HTML 源码' })
        .fill('<h2>第二页标题</h2><p>跨<strong>格式</strong>匹配</p>');
      await dialog.getByRole('button', { name: '应用源码' }).click();
      const navigation = page.getByRole('region', { name: '整篇讲义导航' });
      const query = navigation.getByRole('searchbox', { name: '正文查找' });
      await query.fill('跨格式匹配');
      await expect(navigation.locator('output')).toHaveText('找到 2 处');
      await query.press('Enter');
      await expect(navigation.locator('output')).toHaveText('1 / 2 · 第 1 页');
      await expect(lectureBody.getByRole('heading', { name: 'Safety', exact: true })).toBeVisible();
      await query.press('Enter');
      await expect(navigation.locator('output')).toHaveText('2 / 2 · 第 2 页');
      await expect(
        lectureBody.getByRole('heading', { name: '第二页标题', exact: true }),
      ).toBeVisible();
      await page.getByRole('button', { name: '保存草稿', exact: true }).click();
      await expect(page.getByRole('button', { name: '发布保存版本', exact: true })).toBeEnabled();
    } else {
      await expect(lectureBody).toContainText('再确认防护装置。');
    }
    await page.getByRole('button', { name: '发布保存版本', exact: true }).click();
    await expect(page.getByRole('button', { name: '撤回发布', exact: true })).toBeVisible();
    await lectureDialog.getByRole('button', { name: '关闭', exact: true }).click();
    await expect(lectureDialog).not.toBeVisible();
    await expect(page.getByRole('status').filter({ hasText: '讲义编辑已保存' })).toBeVisible();
    const localLecture = chapter().getByText('连贯备课：设备检查讲义', { exact: true });
    await expect(localLecture).toBeVisible();
    assert.equal(
      (await read()).chapters[0].units.some((u) => u.title === '连贯备课：设备检查讲义'),
      true,
    );
    page.once('dialog', (dialog) => dialog.accept());
    await page.getByRole('button', { name: '发布已保存目录', exact: true }).click();
    await expect(page.getByRole('status').filter({ hasText: '目录已保存' })).toBeVisible();
    await expect(page.getByRole('button', { name: '发布已保存目录', exact: true })).toBeEnabled();
    await chapter().getByLabel('活动类型', { exact: true }).selectOption('作业');
    await chapter().getByLabel('新增学习活动', { exact: true }).fill('连贯备课：检查记录');
    await chapter()
      .getByRole('button', { name: /添加活动/ })
      .click();
    const form = page
      .locator('details.academic-form')
      .filter({ has: page.getByText('新建文字活动', { exact: true }) });
    await expect(form).toHaveAttribute('open', '');
    await expect(form.getByRole('textbox', { name: '活动标题', exact: true })).toHaveValue(
      '连贯备课：检查记录',
    );
    await form
      .getByRole('textbox', { name: '活动要求', exact: true })
      .fill('按顺序记录设备检查步骤。');
    await form.getByRole('button', { name: '保存草稿', exact: true }).click();
    await expect(
      page.getByRole('link', { name: '返回原章节并加入目录', exact: true }),
    ).toBeVisible();
    await expect(page.getByRole('status').filter({ hasText: '操作已完成' })).toBeVisible();
    await page.getByRole('link', { name: '返回原章节并加入目录', exact: true }).click();
    await expect(page.getByRole('status').filter({ hasText: '已加入原章节' })).toBeVisible();
    await page.getByRole('button', { name: '保存目录草稿', exact: true }).click();
    await expect(page.getByRole('status').filter({ hasText: '目录已保存' })).toBeVisible();
    page.once('dialog', (dialog) => dialog.accept());
    await page.getByRole('button', { name: '发布已保存目录', exact: true }).click();
    await expect(page.getByRole('status').filter({ hasText: '引用的内容未发布' })).toBeVisible();
    const activityRow = chapter()
      .locator('.outline-unit')
      .filter({ has: page.getByText('连贯备课：检查记录', { exact: true }) });
    await activityRow.getByRole('link', { name: '编辑活动', exact: true }).click();
    const edit = page
      .locator('.learning-activity')
      .filter({ has: page.getByRole('heading', { name: '连贯备课：检查记录', exact: true }) });
    await expect(edit.locator('details.academic-form')).toHaveAttribute('open', '');
    await edit
      .getByRole('textbox', { name: '活动要求', exact: true })
      .fill('按顺序记录设备检查步骤，并说明理由。');
    page.once('dialog', (dialog) => dialog.dismiss());
    await page.getByRole('link', { name: '返回原章节并加入目录', exact: true }).click();
    await expect(edit.getByRole('textbox', { name: '活动要求', exact: true })).toHaveValue(
      '按顺序记录设备检查步骤，并说明理由。',
    );
    await edit.getByRole('button', { name: '保存草稿', exact: true }).click();
    await expect(page.getByRole('status').filter({ hasText: '操作已完成' })).toBeVisible();
    await edit.getByRole('button', { name: '发布新版本', exact: true }).click();
    await expect(edit).toContainText('已发布');
    await page.getByRole('link', { name: '返回原章节并加入目录', exact: true }).click();
    await expect(page.getByRole('status').filter({ hasText: '没有重复添加' })).toBeVisible();
    const ready = await read();
    assert.equal(ready.chapters[0].units.filter((u) => u.title === '连贯备课：检查记录').length, 1);
    page.once('dialog', (dialog) => dialog.accept());
    await page.getByRole('button', { name: '发布已保存目录', exact: true }).click();
    await expect(page.getByRole('status').filter({ hasText: '目录已保存' })).toBeVisible();
    await page
      .getByRole('button', { name: '发布已保存目录', exact: true })
      .waitFor({ state: 'visible' });
    await page.getByRole('button', { name: '结束编辑', exact: true }).click();
    await page.getByRole('button', { name: '学生视角预览', exact: true }).click();
    const lectureTitle = '连贯备课：设备检查讲义';
    const teacherUrl = page.url();
    const teacherLecture = page.getByRole('button', { name: lectureTitle, exact: true });
    await teacherLecture.click();
    await expect(page.getByRole('region', { name: lectureTitle, exact: true })).toBeVisible();
    await expect(page.locator('.outline-lecture-reading .content-preview')).toContainText(
      rich ? 'Safety' : '再确认防护装置。',
    );
    assert.equal(page.url(), teacherUrl);
    const studentHome = home.replace('/teacher/', '/student/');
    await sp.goto(studentHome);
    const studentLecture = sp.getByRole('button', { name: lectureTitle, exact: true });
    await expect(studentLecture).toBeVisible();
    await expect(sp.getByRole('link', { name: '连贯备课：检查记录', exact: true })).toBeVisible();
    await expect(sp.getByRole('button', { name: /添加活动/ })).toHaveCount(0);
    await studentLecture.click();
    await expect(studentLecture).toHaveAttribute('aria-expanded', 'true');
    assert.equal(sp.url(), studentHome);
    const preview = sp.locator('.content-preview');
    if (rich) {
      await expect(preview.locator('h2')).toHaveText('Safety');
      await expect(preview.locator('strong').first()).toHaveText('Power off');
      await expect(preview.getByRole('heading', { name: 'Inspection', exact: true })).toHaveCSS(
        'text-align',
        'center',
      );
      await expect(preview.locator('table td')).toHaveText('Teacher');
      await expect(preview.getByText('长文末尾标记', { exact: true })).toBeVisible();
      await expect(sp.getByRole('region', { name: '整篇讲义导航' })).toHaveCount(0);
      await expect(sp.getByRole('button', { name: '复制本页链接' })).toHaveCount(0);
      await expect(preview.locator('ul li')).toContainText('Check guards');
      await expect(preview.getByRole('img', { name: 'equipment.png' })).toHaveJSProperty(
        'naturalWidth',
        2,
      );
      await sp.getByRole('button', { name: '下一页', exact: true }).click();
      await expect(preview.getByRole('heading', { name: '第二页标题', exact: true })).toBeVisible();
      assert.equal(sp.url(), studentHome);
      assert.ok(draftImage);
      assert.equal(
        await sp.evaluate(
          async (url) =>
            (await fetch(url, { headers: { 'x-zhiban-request': 'identity-v1' } })).status,
          draftImage,
        ),
        403,
      );
    } else {
      await expect(preview).toContainText('再确认防护装置。');
    }
    await expect(sp.getByRole('textbox', { name: '正文', exact: true })).toHaveCount(0);
    record(
      'author flow: chapter -> lecture create/edit/save/publish -> attach draft -> outline save; chapter -> activity create/edit/publish -> same chapter without duplicate; student sees only published outline',
    );
    // Concurrent chapter removal keeps the created content and does not silently place it elsewhere.
    const target = ready.chapters[0].units.find(
      (u) => u.kind === 'ACTIVITY' && u.title === '连贯备课：检查记录',
    )!;
    await page.goto(home + `#attach-${v7()}-ACTIVITY-${target.target}`);
    await expect(page.getByRole('status').filter({ hasText: '原章节已移除' })).toBeVisible();
    assert.deepEqual((await read()).chapters, ready.chapters);
    await page.goto(home + `#attach-${chapterId}-ACTIVITY-${v7()}`);
    await expect(page.getByRole('status').filter({ hasText: '该内容当前不可访问' })).toBeVisible();
    assert.deepEqual((await read()).chapters, ready.chapters);
    record(
      'author flow: unsaved outline launch blocked; lecture save required before return; activity cancel preserves edits; missing chapter/invalid reference leaves outline unchanged and existing content retained',
    );
  } finally {
    await tc.close();
    await sc.close();
  }
}
