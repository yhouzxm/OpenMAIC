import { DOMParser as ProseMirrorParser, type Node } from 'prosemirror-model';
import {
  lectureAlignments,
  lectureColors,
  lectureLink,
  maxLectureHtmlLength,
  lectureSchema,
} from '@/lib/zhiban/domain/content/lecture';

const plainTags = new Set(
  'b strong i em u s del strike code pre br hr blockquote ul li table thead tbody tfoot tr th td'.split(
    ' ',
  ),
);
const blockTags = /^(?:p|h[1-6])$/;

export function parseLectureHtml(html: string, images: ReadonlySet<string>): Node {
  if (html.length > maxLectureHtmlLength) throw new Error('HTML 源码过长。');
  const template = document.createElement('template');
  template.innerHTML = html;
  for (const element of template.content.querySelectorAll('*')) {
    const tag = element.localName;
    if (
      element.namespaceURI !== 'http://www.w3.org/1999/xhtml' ||
      !(plainTags.has(tag) || blockTags.test(tag) || ['ol', 'a', 'img', 'span'].includes(tag))
    )
      throw new Error(`不支持标签 <${tag}>。`);
    for (const attr of element.attributes) {
      const { name, value } = attr;
      const align = /^text-align:\s*(left|center|right|justify)\s*;?$/i
        .exec(value)?.[1]
        ?.toLowerCase();
      const color = /^color:\s*(#[0-9a-f]{6})\s*;?$/i.exec(value)?.[1]?.toLowerCase();
      const supported =
        (blockTags.test(tag) &&
          ((name === 'style' && lectureAlignments.some((choice) => choice === align)) ||
            (name === 'data-align' && lectureAlignments.some((choice) => choice === value)))) ||
        (tag === 'span' &&
          ((name === 'data-color' && lectureColors.some((choice) => choice === value)) ||
            (name === 'style' && lectureColors.some((choice) => choice === color)))) ||
        (tag === 'ol' && name === 'start' && /^[1-9][0-9]{0,2}$/.test(value)) ||
        (tag === 'img' && ['data-ref', 'alt'].includes(name)) ||
        (tag === 'a' &&
          ((name === 'href' && lectureLink(value)) ||
            (name === 'target' && value === '_blank') ||
            (name === 'rel' && value === 'noopener noreferrer')));
      if (!supported) throw new Error(`<${tag}> 不支持属性 ${name} 或其值。`);
      if (tag === 'span' && name === 'style' && color) element.setAttribute('data-color', color);
    }
    if (tag === 'img' && !images.has(element.getAttribute('data-ref') ?? ''))
      throw new Error('图片须先在正文中上传，源码仅能引用当前正文的图片。');
    if (tag === 'a' && !lectureLink(element.getAttribute('href')))
      throw new Error('链接须使用完整的 HTTP 或 HTTPS 地址。');
  }
  return new ProseMirrorParser(lectureSchema, [
    {
      tag: 'img[data-ref]',
      node: 'image',
      getAttrs: (element) => ({
        ref: element.getAttribute('data-ref'),
        alt: element.getAttribute('alt') ?? '讲义插图',
      }),
    },
    ...ProseMirrorParser.fromSchema(lectureSchema).rules,
  ]).parse(template.content);
}
