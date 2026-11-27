import { Schema, type DOMOutputSpec, type Node, type NodeSpec } from 'prosemirror-model';
import { addListNodes } from 'prosemirror-schema-list';

// Keep the payload inside the frozen PNG text-field size and character contract.
const prefix = '@zhiban-lecture-v1:';
const partPrefix = prefix + 'part:';
const partSize = 1960;
const maxEncodedLength = 28000;
export const maxLectureTextLength = 12000;
export const maxLectureHtmlLength = 64000;
export const isLecturePart = (value: string) => value.startsWith(partPrefix);
const invalidCharacters = /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]/;
const imageId = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
export const isLecture = (text: string) => text.startsWith(prefix);
export const lectureAlignments = ['left', 'center', 'right', 'justify'] as const;
export const lectureColors = ['#b91c1c', '#166534', '#1d4ed8', '#6b21a8'] as const;

const alignment = (element: HTMLElement) => {
  const align =
    element.getAttribute('data-align') ??
    /^text-align:\s*(left|center|right|justify)\s*;?$/i
      .exec(element.getAttribute('style') ?? '')?.[1]
      ?.toLowerCase();
  return lectureAlignments.some((value) => value === align) ? align : null;
};
const block = (tag: string): NodeSpec => ({
  content: 'inline*',
  group: 'block',
  attrs: { align: { default: null } },
  parseDOM: [{ tag, getAttrs: (element) => ({ align: alignment(element) }) }],
  toDOM: (node) => [tag, node.attrs.align ? { 'data-align': node.attrs.align } : {}, 0],
});

export function lectureLink(value: unknown): value is string {
  if (typeof value !== 'string' || value.length > 500 || /[\s\p{Cc}]/u.test(value)) return false;
  if (!/^https?:\/\//i.test(value) || !URL.canParse(value)) return false;
  const url = new URL(value);
  return !!url.hostname && !url.username && !url.password;
}

const mark = (tag: string, aliases: string[] = []) => ({
  parseDOM: [tag, ...aliases].map((name) => ({ tag: name })),
  toDOM: (): DOMOutputSpec => [tag, 0],
});
const headings = [1, 2, 3, 4, 5, 6];
const heading: NodeSpec = {
  ...block('h2'),
  attrs: { level: { default: 2 }, align: { default: null } },
  parseDOM: headings.map((level) => ({
    tag: `h${level}`,
    getAttrs: (element) => ({ level, align: alignment(element) }),
  })),
  toDOM: (node) => [
    `h${node.attrs.level}`,
    node.attrs.align ? { 'data-align': node.attrs.align } : {},
    0,
  ],
};
const cell: NodeSpec = {
  content: 'paragraph+',
  isolating: true,
  parseDOM: [{ tag: 'td' }],
  toDOM: () => ['td', 0],
};
const base = new Schema({
  nodes: {
    doc: { content: 'block+' },
    paragraph: block('p'),
    heading,
    blockquote: {
      content: 'block+',
      group: 'block',
      parseDOM: [{ tag: 'blockquote' }],
      toDOM: () => ['blockquote', 0],
    },
    code_block: {
      content: 'text*',
      marks: '',
      code: true,
      group: 'block',
      parseDOM: [{ tag: 'pre', preserveWhitespace: 'full' }],
      toDOM: () => ['pre', ['code', 0]],
    },
    horizontal_rule: { group: 'block', parseDOM: [{ tag: 'hr' }], toDOM: () => ['hr'] },
    table: {
      content: 'table_row+',
      group: 'block',
      isolating: true,
      parseDOM: [{ tag: 'table' }],
      toDOM: () => ['table', ['tbody', 0]],
    },
    table_row: {
      content: '(table_cell | table_header)+',
      parseDOM: [{ tag: 'tr' }],
      toDOM: () => ['tr', 0],
    },
    table_cell: cell,
    table_header: { ...cell, parseDOM: [{ tag: 'th' }], toDOM: () => ['th', 0] },
    text: { group: 'inline' },
    hard_break: { inline: true, group: 'inline', parseDOM: [{ tag: 'br' }], toDOM: () => ['br'] },
    image: {
      inline: true,
      group: 'inline',
      atom: true,
      attrs: { ref: {}, alt: { default: '讲义插图' } },
      toDOM: (node) => ['img', { 'data-ref': node.attrs.ref, alt: node.attrs.alt }],
    },
  },
  marks: {
    strong: mark('strong', ['b']),
    em: mark('em', ['i']),
    underline: mark('u'),
    strike: mark('s', ['del', 'strike']),
    code: mark('code'),
    link: {
      attrs: { href: {} },
      inclusive: false,
      parseDOM: [
        {
          tag: 'a[href]',
          getAttrs(element) {
            const href = element.getAttribute('href');
            return lectureLink(href) ? { href } : false;
          },
        },
      ],
      toDOM: (mark) => [
        'a',
        { href: mark.attrs.href, target: '_blank', rel: 'noopener noreferrer' },
        0,
      ],
    },
    color: {
      attrs: { value: {} },
      parseDOM: [
        {
          tag: 'span[data-color]',
          getAttrs(element) {
            const value = element.getAttribute('data-color');
            return lectureColors.some((color) => color === value) ? { value } : false;
          },
        },
      ],
      toDOM: (mark) => ['span', { 'data-color': mark.attrs.value }, 0],
    },
  },
});
export const lectureSchema = new Schema({
  nodes: addListNodes(base.spec.nodes, 'paragraph block*', 'block'),
  marks: base.spec.marks,
});

// Omit new default attributes so previously published v1 bodies keep their exact encoding.
export function encodeLecture(doc: Node) {
  const encode = (node: Node) => {
    const value = node.toJSON();
    if (node.type.name === 'heading' || node.type.name === 'paragraph') {
      const { align, level } = node.attrs;
      const attrs = { ...(level && level !== 2 ? { level } : {}), ...(align ? { align } : {}) };
      if (Object.keys(attrs).length) value.attrs = attrs;
      else delete value.attrs;
    }
    if (node.childCount) {
      value.content = [];
      node.forEach((child) => value.content.push(encode(child)));
    }
    return value;
  };
  return (
    prefix +
    JSON.stringify(encode(doc)).replace(
      /[<>&]/g,
      (char) => '\\u' + char.charCodeAt(0).toString(16).padStart(4, '0'),
    )
  );
}

export function readLecture(value: string): { doc: Node; images: string[] } {
  if (!isLecture(value) || value.length > maxEncodedLength || !value.isWellFormed())
    throw new Error('Invalid rich lecture');
  const doc = lectureSchema.nodeFromJSON(JSON.parse(value.slice(prefix.length)));
  doc.check();
  if (doc.type !== lectureSchema.topNodeType || encodeLecture(doc) !== value)
    throw new Error('Invalid rich lecture document');
  if (doc.textContent.length > maxLectureTextLength) throw new Error('Lecture text is too long');
  const images: string[] = [];
  let nodes = 0;
  const visit = (node: Node, depth: number) => {
    if (depth > 12 || ++nodes > 2000) throw new Error('Rich lecture is too complex');
    if (node.isText && (!node.text!.isWellFormed() || invalidCharacters.test(node.text!)))
      throw new Error('Invalid lecture text');
    for (const mark of node.marks) {
      if (mark.type.name === 'link' && !lectureLink(mark.attrs.href))
        throw new Error('Invalid link');
      if (mark.type.name === 'color' && !lectureColors.includes(mark.attrs.value))
        throw new Error('Invalid color');
    }
    if (
      node.attrs.align !== undefined &&
      node.attrs.align !== null &&
      !lectureAlignments.includes(node.attrs.align)
    )
      throw new Error('Invalid alignment');
    if (node.type.name === 'heading' && !headings.includes(node.attrs.level))
      throw new Error('Invalid heading');
    if (
      node.type.name === 'ordered_list' &&
      (!Number.isSafeInteger(node.attrs.order) || node.attrs.order < 1 || node.attrs.order > 999)
    )
      throw new Error('Invalid list numbering');
    if (node.type.name === 'table') {
      const columns = node.firstChild!.childCount;
      if (columns > 8 || node.childCount > 12) throw new Error('Invalid table size');
      node.forEach((row) => {
        if (row.childCount !== columns) throw new Error('Invalid table columns');
      });
    }
    if (node.type.name === 'image') {
      const { ref, alt } = node.attrs;
      if (
        typeof ref !== 'string' ||
        !imageId.test(ref) ||
        images.includes(ref) ||
        typeof alt !== 'string' ||
        alt.length > 120 ||
        !alt.isWellFormed() ||
        invalidCharacters.test(alt) ||
        images.length >= 16
      )
        throw new Error('Invalid lecture image');
      images.push(ref);
    }
    node.forEach((child) => visit(child, depth + 1));
  };
  visit(doc, 0);
  return { doc, images };
}

/** Store one logical rich body as adjacent, individually valid text elements. */
export function splitLecture(value: string): string[] {
  if (value.length <= 2000) return [value];
  const parts: string[] = [];
  let from = 0;
  while (from < value.length) {
    let end = Math.min(from + partSize, value.length);
    const last = value.charCodeAt(end - 1);
    if (end < value.length && last >= 0xd800 && last <= 0xdbff) end--;
    const label = parts.length ? `${partPrefix}${parts.length}:` : '';
    parts.push(label + value.slice(from, end));
    from = end;
  }
  return parts;
}

/** Read and validate the only rich body on a page, including its placement and part order. */
export function readLecturePage(texts: readonly (string | undefined)[]) {
  let body: { start: number; end: number; value: string; doc: Node; images: string[] } | undefined;
  for (let start = 0; start < texts.length; start++) {
    const head = texts[start];
    if (head === undefined) continue;
    if (isLecturePart(head)) throw new Error('Orphan lecture part');
    if (!isLecture(head)) continue;
    if (body) throw new Error('Multiple lecture bodies on one page');
    let end = start + 1;
    let value = head;
    while (end < texts.length) {
      const part = texts[end];
      if (part === undefined || !isLecturePart(part)) break;
      const label = `${partPrefix}${end - start}:`;
      if (!part.startsWith(label)) throw new Error('Lecture parts out of order');
      value += part.slice(label.length);
      if (value.length > maxEncodedLength) throw new Error('Lecture is too large');
      end++;
    }
    const lecture = readLecture(value);
    const parts = splitLecture(value);
    if (parts.length !== end - start || parts.some((part, index) => part !== texts[start + index]))
      throw new Error('Invalid lecture parts');
    body = { start, end, value, ...lecture };
    start = end - 1;
  }
  return body;
}

export function lectureFromText(value: string) {
  if (isLecture(value)) return readLecture(value).doc;
  return lectureSchema.node(
    'doc',
    null,
    value
      .split(/\r\n?|\n/)
      .map((line) =>
        lectureSchema.node('paragraph', null, line ? lectureSchema.text(line) : undefined),
      ),
  );
}

const escape = (value: string) =>
  value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// Only schema-generated tags and attributes enter this serializer.
export function renderLecture(doc: Node, imageUrl?: (ref: string) => string | undefined): string {
  const output = (spec: DOMOutputSpec | 0, content: string): string => {
    if (spec === 0) return content;
    if (!Array.isArray(spec)) throw new Error('Unexpected lecture markup');
    const [tag, ...parts] = spec;
    const attributes =
      parts[0] && !Array.isArray(parts[0]) && typeof parts[0] === 'object'
        ? (parts.shift() as Record<string, unknown>)
        : {};
    const start = `<${tag}${Object.entries(attributes)
      .map(([key, value]) => ` ${key}="${escape(String(value))}"`)
      .join('')}>`;
    if (['img', 'hr', 'br'].includes(tag)) return start;
    return start + parts.map((part) => output(part, content)).join('') + `</${tag}>`;
  };
  const render = (node: Node): string => {
    const children: string[] = [];
    node.forEach((child) => children.push(render(child)));
    let html = node.isText ? escape(node.text!) : children.join('');
    if (node.type.name === 'image' && imageUrl) {
      const url = imageUrl(node.attrs.ref);
      html = url
        ? output(['img', { referrerpolicy: 'same-origin', src: url, alt: node.attrs.alt }], '')
        : '';
    } else if (!node.isText && node.type.spec.toDOM) {
      html = output(node.type.spec.toDOM(node), html);
    }
    for (const mark of [...node.marks].reverse())
      html = output(mark.type.spec.toDOM!(mark, node.isInline), html);
    return html;
  };
  return render(doc);
}
