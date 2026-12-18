import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { v7 } from 'uuid';
import { join } from 'node:path';
import { expect } from '@playwright/test';
import {
  encodeLecture,
  lectureFromText,
  lectureSchema,
  splitLecture,
} from '../../lib/zhiban/domain/content/lecture';
import type { prepareProductionTeaching } from '../zhiban-deploy/verify-production-teaching';

export async function verifyCourseReader(
  {
    browser,
    actors,
    origin,
    tenant,
    trial,
    http,
  }: Awaited<ReturnType<typeof prepareProductionTeaching>>,
  longRead = false,
) {
  const [teacher, student] = actors;
  const content = `/api/zhiban/content/${tenant}/offerings/${trial.offeringId}`;
  const outline = `/api/zhiban/learning/${tenant}/offerings/${trial.offeringId}/outline`;
  const send = async (path: string, command: object) => {
    const result = await http(path, teacher, command);
    assert.equal(result.status, 200, JSON.stringify({ command, response: result.json }));
    return result.json as { id: string; revision: string };
  };
  const resources = [];
  for (const [title, text] of [
    [
      '学习说明',
      '先记录观察事实，再比较两次读数。\n\n本节学习要求把设备名称、观察时间和读数分别记清。记录中保留原始数值，以便下一班核对。\n\n比较前后两次记录时，先说明发生了什么变化，再提出可以检查的步骤。尚未验证的原因需要明确标注。',
    ],
    [
      '交接记录示例',
      '写明时间、数据差异和待核实事项。\n\n08:00，工件通过 20 件，传感器产生 20 个脉冲。10:00，工件通过 20 件，传感器产生 18 个脉冲。\n\n两次通过数量相同，第二次的脉冲少了 2 个。下一班可先核对原始记录时间，再检查传感器信号。',
    ],
  ]) {
    const created = await send(content, { type: 'CREATE_CONTENT', title });
    const data = (await http(content, teacher)).json as {
      resources: { id: string; revision: string; draft: { slides: { elements: unknown[] }[] } }[];
    };
    const resource = data.resources.find((row) => row.id === created.id)!;
    const draft = resource.draft;
    const doc =
      title === '学习说明'
        ? lectureSchema.nodeFromJSON({
            type: 'doc',
            content: [
              {
                type: 'paragraph',
                content: [
                  {
                    type: 'text',
                    text: '本节的学习目标是掌握在设备运行与交接过程中，如何规范地记录观察到的事实、比较两次读数，并写明复核步骤，为后续的判断与处理提供可靠依据。',
                  },
                ],
              },
              ...['记录观察事实', '比较两次读数', '写明复核步骤'].flatMap((heading, index) => [
                {
                  type: 'heading',
                  attrs: { level: 2 },
                  content: [{ type: 'text', text: `${index + 1}. ${heading}` }],
                },
                {
                  type: 'paragraph',
                  content: [
                    {
                      type: 'text',
                      text:
                        index === 0
                          ? '先记录观察事实，再比较两次读数。在查看设备状态或读数时，按时间顺序如实记录看到的具体情况，包括设备名称、读数、状态描述等。记录应客观、准确，避免主观判断或未观察到的情况。'
                          : index === 1
                            ? '将本次读数与上一次的读数进行对照，关注两者的数值差异和变化趋势。比较时应明确写出两次读数的数值，并简要说明是否存在异常变化。'
                            : '当发现读数存在异常或需要确认时，写明具体的复核步骤，例如再次读取、检查连接或相关设置、确认记录是否一致等，并按实际顺序简要描述操作过程。',
                    },
                  ],
                },
              ]),
            ],
          })
        : lectureFromText(text);
    draft.slides[0].elements = splitLecture(encodeLecture(doc)).map((text) => ({
      id: v7(),
      text,
      x: 30,
      y: 30,
      width: 800,
      height: 100,
    }));
    if (longRead && title === '学习说明') {
      const page = {
        id: v7(),
        elements: splitLecture(
          encodeLecture(lectureFromText('核对时间、设备和记录。'.repeat(48) + '原章末页复核完成')),
        ).map((text) => ({ id: v7(), text, x: 30, y: 30, width: 800, height: 100 })),
      };
      draft.slides.push(page);
    }
    await send(content, {
      type: 'SAVE_CONTENT',
      id: created.id,
      revision: resource.revision,
      ...draft,
    });
    const refreshed = (await http(content, teacher)).json as typeof data;
    const revision = refreshed.resources.find((row) => row.id === created.id)!.revision;
    await send(content, { type: 'PUBLISH_CONTENT', id: created.id, revision });
    resources.push({ id: created.id, title });
  }
  const data = (await http(outline, teacher)).json as { revision: string };
  const saved = await send(outline, {
    type: 'SAVE_OUTLINE',
    revision: data.revision,
    chapters: resources.map((resource, index) => ({
      id: randomUUID(),
      title: index === 0 ? '课程导学' : '第一章 · 交接记录',
      units: [{ id: randomUUID(), kind: 'LECTURE', title: resource.title, target: resource.id }],
    })),
  });
  await send(outline, { type: 'PUBLISH_OUTLINE', revision: saved.revision });
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  try {
    const page = await context.newPage();
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    const capture = async (name: string) => {
      if (process.env.ZHIBAN_READER_SCREENSHOTS)
        await page.screenshot({ path: join(process.env.ZHIBAN_READER_SCREENSHOTS, name + '.png') });
    };
    const course = (role: string) =>
      origin +
      `/zhiban/${role}/courses/${trial.courseId}?space=${tenant}&offering=${trial.offeringId}`;
    for (const [actor, role] of [
      [teacher, 'teacher'],
      [student, 'student'],
    ] as const) {
      await context.clearCookies();
      await page.goto(origin + '/zhiban');
      await page.getByLabel('账号', { exact: true }).fill(actor.uid);
      await page.getByLabel('密码', { exact: true }).fill(actor.password);
      await page.getByRole('button', { name: '登录', exact: true }).click();
      await page.getByRole('link', { name: '试用课程：机电入门', exact: true }).click();
      await expect(
        page.getByRole('heading', { name: '试用课程：机电入门', exact: true }),
      ).toBeVisible();
      await expect(page.locator('.course-title-line > .course-title-badges')).toHaveCount(1);
      await expect(page.locator('.course-overview-stats')).toHaveCount(0);
      await expect(page.locator('.course-home-return')).toBeVisible();
      assert(
        await page
          .locator('.course-outline')
          .evaluate((element) => element.getBoundingClientRect().height > 600),
      );
      await expect(page.getByLabel('内容类型')).toBeVisible();
      const expand = page.getByRole('button', { name: '全部展开／收起' });
      await expect(expand).toHaveText('展开全部');
      await expand.click();
      await expect(expand).toHaveText('收起全部');
      await expect(expand).toHaveAttribute('aria-expanded', 'true');
      await expand.click();
      await expect(expand).toHaveText('展开全部');
      await expect(expand).toHaveAttribute('aria-expanded', 'false');
      if (role === 'student')
        await expect(page.getByRole('button', { name: '编辑课程结构', exact: true })).toHaveCount(
          0,
        );
      await page.locator('summary.outline-chapter-title').first().click();
      await capture(`${role}-course-desktop`);
      if (role === 'teacher') {
        await page.locator('.course-view-options > summary').click();
        await page.getByRole('button', { name: '学生视角预览', exact: true }).click();
      }
      await expect(page.locator('details.outline-chapter[open]')).toHaveCount(1);
      if (role === 'teacher') await capture('course-directory');
      await page.getByRole('button', { name: '学习说明', exact: true }).click();
      const reader = page.getByRole('region', { name: '知识点阅读' });
      await expect(reader).toBeVisible();
      await expect(reader.locator('.course-reading-metadata')).toContainText('所属章节：');
      await expect(reader.locator('.course-reading-directory > h2')).toHaveText('课程章节');
      await expect(reader.getByRole('button', { name: '上一个', exact: true })).toBeDisabled();
      await expect(reader.locator('.outline-lecture-reading')).toContainText('先记录观察事实');
      await reader.getByRole('button', { name: '下一个', exact: true }).click();
      await expect(reader.locator('.outline-lecture-reading')).toContainText('写明时间');
      await expect(reader.getByRole('button', { name: '下一个', exact: true })).toBeDisabled();
      await reader.getByRole('button', { name: '上一个', exact: true }).click();
      await expect(reader.locator('.outline-lecture-reading')).toContainText('先记录观察事实');
      if (role === 'teacher') await capture('course-reader');
      await page.setViewportSize({ width: 390, height: 844 });
      const menu = reader.getByRole('button', { name: '打开或关闭知识点目录' });
      await menu.click();
      await expect(reader.getByRole('navigation', { name: '知识点目录' })).toBeVisible();
      await reader.locator('.course-reading-directory summary').nth(1).click();
      await reader.getByRole('button', { name: '交接记录示例', exact: true }).click();
      await expect(reader.locator('.outline-lecture-reading')).toContainText('写明时间');
      await expect(reader.getByRole('navigation', { name: '知识点目录' })).toBeHidden();
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      if (role === 'student') await capture('course-reader-mobile');
      await reader.getByRole('button', { name: '返回课程', exact: true }).click();
      await expect(reader).toHaveCount(0);
      await expect(page.getByRole('heading', { name: '课程结构', exact: true })).toBeVisible();
      await expect(page).toHaveURL(course(role));
      for (const viewport of [
        { width: 375, height: 812 },
        { width: 844, height: 390 },
        { width: 768, height: 1024 },
      ]) {
        await page.setViewportSize(viewport);
        assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
        assert(
          await page.locator('.course-workspace').evaluate((element) => {
            const hero = element.querySelector('.course-hero')!.getBoundingClientRect();
            const body = element.querySelector('.course-body')!.getBoundingClientRect();
            return hero.bottom <= body.top + 1;
          }),
        );
        await expect(page.getByLabel('内容类型')).toBeVisible();
        await capture(`${role}-course-${viewport.width}`);
      }
      await page.setViewportSize({ width: 1440, height: 900 });
    }
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
}
