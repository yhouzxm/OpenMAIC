import React, { useEffect, useRef, useState } from 'react';
import {
  AlignLeft,
  Baseline,
  Bold,
  ChevronDown,
  Code,
  Columns3,
  FileCode,
  Heading,
  Heading2,
  ImagePlus,
  Italic,
  Link,
  List,
  ListEnd,
  ListOrdered,
  Minus,
  Outdent,
  Pilcrow,
  Quote,
  Redo2,
  Rows3,
  SquareCode,
  Strikethrough,
  Table,
  Trash2,
  Underline,
  Undo2,
  Unlink,
  type LucideIcon,
} from 'lucide-react';
import { baseKeymap, lift, setBlockType, toggleMark, wrapIn } from 'prosemirror-commands';
import { history, redo, undo } from 'prosemirror-history';
import { keymap } from 'prosemirror-keymap';
import { liftListItem, sinkListItem, splitListItem, wrapInList } from 'prosemirror-schema-list';
import { EditorState, type Command } from 'prosemirror-state';
import { EditorView } from 'prosemirror-view';
import {
  encodeLecture,
  lectureFromText,
  lectureSchema,
  lectureLink,
  lectureColors,
  maxLectureTextLength,
  readLecture,
  renderLecture,
} from '@/lib/zhiban/domain/content/lecture';
import { parseLectureHtml } from './lecture-html';

export type InlineImage = { ref: string; assetId?: string; file?: File; alt: string };

export function LectureEditor({
  value,
  disabled,
  onChange,
  onUpload,
  imageUrl,
  imageFile,
  onSourceDirty,
}: {
  value: string;
  disabled: boolean;
  onChange(value: string): boolean | void;
  onUpload?(file: File): Promise<InlineImage | undefined>;
  imageUrl(ref: string): string | undefined;
  imageFile(ref: string): File | undefined;
  onSourceDirty?(dirty: boolean): void;
}) {
  const mount = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const imageInput = useRef<HTMLInputElement>(null);
  const sourceDialog = useRef<HTMLDialogElement>(null);
  const sourceStart = useRef('');
  const [source, setSource] = useState('');
  const [sourceError, setSourceError] = useState('');
  const dirtyCallback = useRef(onSourceDirty);
  dirtyCallback.current = onSourceDirty;
  useEffect(() => () => dirtyCallback.current?.(false), []);
  const props = useRef({ value, disabled, onChange, imageUrl, imageFile });
  props.current = { value, disabled, onChange, imageUrl, imageFile };
  const [uploading, setUploading] = useState(false);
  const [message, setMessage] = useState('');
  const uploadingRef = useRef(false);
  const { paragraph, heading, bullet_list, ordered_list, list_item, hard_break } =
    lectureSchema.nodes;
  useEffect(() => {
    const editor = new EditorView(mount.current!, {
      state: EditorState.create({
        doc: lectureFromText(props.current.value),
        plugins: [
          history(),
          keymap({
            'Mod-b': toggleMark(lectureSchema.marks.strong),
            'Mod-i': toggleMark(lectureSchema.marks.em),
            'Mod-u': toggleMark(lectureSchema.marks.underline),
            'Mod-z': undo,
            'Mod-Shift-z': redo,
            Enter: splitListItem(list_item),
            Tab: sinkListItem(list_item),
            'Shift-Tab': liftListItem(list_item),
            'Shift-Enter': (state, dispatch) => {
              dispatch?.(state.tr.replaceSelectionWith(hard_break.create()).scrollIntoView());
              return true;
            },
          }),
          keymap(baseKeymap),
        ],
      }),
      attributes: {
        class: 'lecture-body',
        role: 'textbox',
        'aria-label': '正文',
        'aria-multiline': 'true',
      },
      editable: () => !props.current.disabled && !uploadingRef.current,
      nodeViews: {
        image(node) {
          const url = props.current.imageUrl(node.attrs.ref);
          const file = props.current.imageFile(node.attrs.ref);
          if (!url && file) {
            const dom = document.createElement('canvas');
            dom.setAttribute('role', 'img');
            dom.setAttribute('aria-label', node.attrs.alt);
            void createImageBitmap(file)
              .then((bitmap) => {
                dom.width = bitmap.width;
                dom.height = bitmap.height;
                dom.getContext('2d')?.drawImage(bitmap, 0, 0);
                bitmap.close();
              })
              .catch(() => {});
            return { dom };
          }
          const dom = document.createElement('img');
          dom.referrerPolicy = 'same-origin';
          if (url) dom.src = url;
          dom.alt = node.attrs.alt;
          return { dom };
        },
      },
      dispatchTransaction(transaction) {
        const next = editor.state.apply(transaction);
        if (transaction.docChanged) {
          const encoded = encodeLecture(next.doc);
          try {
            readLecture(encoded);
          } catch {
            setMessage('本页的文字、排版与图片引用超出容量。请缩减内容或另加一页。');
            return;
          }
          if (props.current.onChange(encoded) === false) return;
          setMessage('');
        }
        editor.updateState(next);
      },
    });
    view.current = editor;
    return () => {
      view.current = null;
      editor.destroy();
    };
  }, [list_item, hard_break]);
  useEffect(() => {
    const editor = view.current;
    if (!editor) return;
    const doc = lectureFromText(value);
    if (!doc.eq(editor.state.doc))
      editor.updateState(EditorState.create({ doc, plugins: editor.state.plugins }));
    editor.setProps({ editable: () => !props.current.disabled && !uploadingRef.current });
  }, [value, disabled, uploading]);

  const apply = (command: Command) => {
    const editor = view.current;
    if (editor) {
      editor.focus();
      command(editor.state, editor.dispatch, editor);
    }
  };
  const { nodes, marks } = lectureSchema;
  const align =
    (value: string): Command =>
    (state, dispatch) => {
      const { from, to } = state.selection;
      const tr = state.tr;
      state.doc.nodesBetween(from, to, (node, position) => {
        if (node.type === paragraph || node.type === heading) {
          tr.setNodeMarkup(position, undefined, { ...node.attrs, align: value || null });
          return false;
        }
        return true;
      });
      if (tr.docChanged) dispatch?.(tr);
      return tr.docChanged;
    };
  const addLink: Command = (state, dispatch) => {
    const href = window.prompt('输入完整的 HTTP 或 HTTPS 链接');
    if (href === null) return false;
    if (!lectureLink(href)) {
      setMessage('链接须使用完整的 HTTP 或 HTTPS 地址。');
      return false;
    }
    const { from, to, empty } = state.selection;
    const mark = marks.link.create({ href });
    dispatch?.(
      empty
        ? state.tr.replaceSelectionWith(lectureSchema.text(href, [mark]), false)
        : state.tr.removeMark(from, to, marks.link).addMark(from, to, mark),
    );
    return true;
  };
  const insertTable: Command = (state, dispatch) => {
    const row = (cell: typeof nodes.table_cell) =>
      nodes.table_row.create(
        null,
        Array.from({ length: 2 }, () => cell.createAndFill()!),
      );
    dispatch?.(
      state.tr.replaceSelectionWith(
        nodes.table.create(null, [row(nodes.table_header), row(nodes.table_cell)]),
      ),
    );
    return true;
  };
  const resizeTable =
    (action: 'row' | 'column' | 'delete'): Command =>
    (state, dispatch) => {
      const { $from } = state.selection;
      let depth = $from.depth;
      while (depth > 0 && $from.node(depth).type !== nodes.table) depth--;
      if (depth === 0) {
        setMessage('请先将光标放进表格。');
        return false;
      }
      const table = $from.node(depth);
      const start = $from.before(depth);
      if (action === 'delete') {
        dispatch?.(state.tr.delete(start, start + table.nodeSize));
        return true;
      }
      const rows = Array.from({ length: table.childCount }, (_, index) => table.child(index));
      if (action === 'row') {
        const cells = Array.from(
          { length: rows[0].childCount },
          () => nodes.table_cell.createAndFill()!,
        );
        rows.splice($from.index(depth) + 1, 0, nodes.table_row.create(null, cells));
      } else {
        for (const [index, row] of rows.entries()) {
          const cells = Array.from({ length: row.childCount }, (_, position) =>
            row.child(position),
          );
          cells.splice($from.index(depth + 1) + 1, 0, cells[0].type.createAndFill()!);
          rows[index] = nodes.table_row.create(null, cells);
        }
      }
      dispatch?.(
        state.tr.replaceWith(start, start + table.nodeSize, nodes.table.create(null, rows)),
      );
      return true;
    };
  const buttonGroups: [string, LucideIcon, Command][][] = [
    [
      ['撤销正文编辑', Undo2, undo],
      ['重做正文编辑', Redo2, redo],
    ],
    [
      ['段落', Pilcrow, setBlockType(paragraph)],
      ['小标题', Heading2, setBlockType(heading)],
    ],
    [
      ['粗体', Bold, toggleMark(marks.strong)],
      ['斜体', Italic, toggleMark(marks.em)],
      ['下划线', Underline, toggleMark(marks.underline)],
      ['删除线', Strikethrough, toggleMark(marks.strike)],
      ['行内代码', Code, toggleMark(marks.code)],
    ],
    [
      ['项目符号列表', List, wrapInList(bullet_list)],
      ['编号列表', ListOrdered, wrapInList(ordered_list)],
      ['退出列表', ListEnd, liftListItem(list_item)],
      ['引用', Quote, wrapIn(nodes.blockquote)],
      ['取消缩进', Outdent, lift],
      ['代码块', SquareCode, setBlockType(nodes.code_block)],
    ],
    [
      ['链接', Link, addLink],
      [
        '移除链接',
        Unlink,
        (state, dispatch) => {
          const { from, to } = state.selection;
          if (from === to) {
            setMessage('请先选中链接文字。');
            return false;
          }
          dispatch?.(state.tr.removeMark(from, to, marks.link));
          return true;
        },
      ],
      [
        '分隔线',
        Minus,
        (state, dispatch) => {
          dispatch?.(state.tr.replaceSelectionWith(nodes.horizontal_rule.create()));
          return true;
        },
      ],
    ],
    [
      ['表格', Table, insertTable],
      ['插入表格行', Rows3, resizeTable('row')],
      ['插入表格列', Columns3, resizeTable('column')],
      ['删除表格', Trash2, resizeTable('delete')],
    ],
  ];
  const openSource = () => {
    const editor = view.current;
    if (!editor) return;
    const html = renderLecture(editor.state.doc);
    sourceStart.current = html;
    setSource(html);
    setSourceError('');
    sourceDialog.current?.showModal();
  };
  const closeSource = () => {
    sourceDialog.current?.close();
    onSourceDirty?.(false);
  };
  const applySource = () => {
    const editor = view.current;
    if (!editor) return;
    try {
      const images = new Set(readLecture(encodeLecture(editor.state.doc)).images);
      const doc = parseLectureHtml(source, images);
      const encoded = encodeLecture(doc);
      readLecture(encoded);
      editor.dispatch(editor.state.tr.replaceWith(0, editor.state.doc.content.size, doc.content));
      if (!editor.state.doc.eq(doc)) throw new Error('正文未应用，请检查当前讲义状态。');
      closeSource();
      editor.focus();
    } catch (error) {
      setSourceError(error instanceof Error ? error.message : 'HTML 无法应用。');
    }
  };
  return (
    <div className="lecture-body-field">
      <span>正文</span>
      <div className="lecture-tools" role="group" aria-label="正文格式">
        {buttonGroups.map((buttons) => (
          <div className="lecture-tools-group" key={buttons[0][0]}>
            {buttons.map(([label, Icon, command]) => (
              <button
                key={label}
                type="button"
                aria-label={label}
                title={label}
                disabled={disabled || uploading}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => apply(command)}
              >
                <Icon aria-hidden="true" />
              </button>
            ))}
          </div>
        ))}
        <div className="lecture-tools-group">
          <label className="lecture-tool-select">
            <Heading aria-hidden="true" />
            <ChevronDown aria-hidden="true" />
            <select
              aria-label="标题级别"
              title="标题级别"
              disabled={disabled || uploading}
              value=""
              onChange={(event) =>
                apply(setBlockType(heading, { level: Number(event.target.value) }))
              }
            >
              <option value="" disabled>
                选择级别
              </option>
              {[1, 2, 3, 4, 5, 6].map((level) => (
                <option key={level} value={level}>
                  H{level}
                </option>
              ))}
            </select>
          </label>
          <label className="lecture-tool-select">
            <AlignLeft aria-hidden="true" />
            <ChevronDown aria-hidden="true" />
            <select
              aria-label="对齐方式"
              title="对齐方式"
              disabled={disabled || uploading}
              value=""
              onChange={(event) => apply(align(event.target.value))}
            >
              <option value="" disabled>
                选择对齐
              </option>
              <option value="left">左对齐</option>
              <option value="center">居中</option>
              <option value="right">右对齐</option>
              <option value="justify">两端对齐</option>
            </select>
          </label>
          <label className="lecture-tool-select">
            <Baseline aria-hidden="true" />
            <ChevronDown aria-hidden="true" />
            <select
              aria-label="文字颜色"
              title="文字颜色"
              disabled={disabled || uploading}
              value=""
              onChange={(event) => {
                const value = event.target.value;
                apply((state, dispatch) => {
                  const { from, to, empty } = state.selection;
                  const tr = empty
                    ? state.tr.removeStoredMark(marks.color)
                    : state.tr.removeMark(from, to, marks.color);
                  if (value !== 'default') {
                    const mark = marks.color.create({ value });
                    if (empty) tr.addStoredMark(mark);
                    else tr.addMark(from, to, mark);
                  }
                  dispatch?.(tr);
                  return true;
                });
              }}
            >
              <option value="" disabled>
                选择颜色
              </option>
              <option value="default">默认</option>
              {lectureColors.map((color, index) => (
                <option key={color} value={color}>
                  {['红色', '绿色', '蓝色', '紫色'][index]}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="lecture-tools-group">
          <button
            type="button"
            aria-label="HTML 源码"
            title="HTML 源码"
            disabled={disabled || uploading}
            onClick={openSource}
          >
            <FileCode aria-hidden="true" />
          </button>
          {onUpload && (
            <>
              <button
                type="button"
                aria-label="插入图片"
                title="插入图片（PNG、JPEG、WebP、GIF）"
                disabled={disabled || uploading}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => imageInput.current?.click()}
              >
                <ImagePlus aria-hidden="true" />
              </button>
              <input
                ref={imageInput}
                type="file"
                hidden
                accept="image/png,image/jpeg,image/webp,image/gif,.png,.jpg,.jpeg,.webp,.gif"
                disabled={disabled || uploading}
                onChange={async (event) => {
                  const file = event.currentTarget.files?.[0];
                  event.currentTarget.value = '';
                  if (!file || uploadingRef.current) return;
                  uploadingRef.current = true;
                  setUploading(true);
                  try {
                    const uploaded = await onUpload(file);
                    const editor = view.current;
                    if (!uploaded || !editor) return;
                    editor.dispatch(
                      editor.state.tr
                        .replaceSelectionWith(
                          lectureSchema.nodes.image.create({
                            ref: uploaded.ref,
                            alt: uploaded.alt,
                          }),
                        )
                        .scrollIntoView(),
                    );
                    editor.focus();
                  } finally {
                    uploadingRef.current = false;
                    setUploading(false);
                  }
                }}
              />
            </>
          )}
        </div>
      </div>
      <div ref={mount} />
      <small>
        每页正文最多 {maxLectureTextLength.toLocaleString('zh-CN')}{' '}
        字符，复杂排版和图片也计入页面容量。
      </small>
      {message && <small role="status">{message}</small>}
      <dialog
        className="lecture-source"
        ref={sourceDialog}
        aria-label="编辑 HTML 源码"
        onCancel={(event) => {
          if (source !== sourceStart.current) event.preventDefault();
        }}
        onClose={() => onSourceDirty?.(false)}
      >
        <h3>编辑 HTML 源码</h3>
        <p>支持正文排版标签。图片请先从编辑器上传，再在源码中调整位置。</p>
        <textarea
          aria-label="HTML 源码"
          spellCheck={false}
          value={source}
          onChange={(event) => {
            setSource(event.target.value);
            onSourceDirty?.(event.target.value !== sourceStart.current);
            setSourceError('');
          }}
        />
        {sourceError && <p role="alert">{sourceError}</p>}
        <div className="content-controls">
          <button type="button" onClick={applySource}>
            应用源码
          </button>
          <button type="button" onClick={closeSource}>
            {source === sourceStart.current ? '关闭' : '放弃源码改动'}
          </button>
        </div>
      </dialog>
    </div>
  );
}
