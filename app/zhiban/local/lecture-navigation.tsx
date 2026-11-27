import React, { useEffect, useId, useMemo, useRef, useState, type RefObject } from 'react';

const headingSelector = 'h1,h2,h3,h4,h5,h6';
const textBlockSelector = `p,pre,li,td,th,blockquote,${headingSelector}`;
const matchHighlight = 'zhiban-lecture-matches';
const currentHighlight = 'zhiban-lecture-current';

function textBlocks(body: HTMLElement | DocumentFragment) {
  const walker = document.createTreeWalker(body, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, {
    acceptNode(node) {
      if (node instanceof Element) {
        if (node.matches('[aria-hidden="true"]')) return NodeFilter.FILTER_REJECT;
        return node.matches('br,hr,img,canvas') ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP;
      }
      return NodeFilter.FILTER_ACCEPT;
    },
  });
  const blocks: { text: string; pieces: { node: Text; start: number; end: number }[] }[] = [];
  let block: Element | null | undefined;
  let text = '';
  let pieces: (typeof blocks)[number]['pieces'] = [];
  const flush = () => {
    if (pieces.length) blocks.push({ text, pieces });
    text = '';
    pieces = [];
  };
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (!(node instanceof Text)) {
      flush();
      block = undefined;
      continue;
    }
    if (!node.data) continue;
    const next = node.parentElement?.closest(textBlockSelector);
    if (next !== block) {
      flush();
      block = next;
    }
    pieces.push({ node, start: text.length, end: text.length + node.length });
    text += node.data;
  }
  flush();
  return blocks;
}

const headingsOf = (body: HTMLElement | DocumentFragment) =>
  Array.from(body.querySelectorAll<HTMLElement>(headingSelector)).filter((element) =>
    element.textContent?.trim(),
  );

function findMatches(body: HTMLElement, pattern: RegExp): Range[] {
  const results: Range[] = [];
  for (const { text, pieces } of textBlocks(body)) {
    let index = 0;
    for (const match of text.matchAll(pattern)) {
      const start = match.index;
      const end = start + match[0].length;
      while (pieces[index].end <= start) index++;
      let tail = index;
      while (pieces[tail].end < end) tail++;
      const range = document.createRange();
      range.setStart(pieces[index].node, start - pieces[index].start);
      range.setEnd(pieces[tail].node, end - pieces[tail].start);
      results.push(range);
    }
  }
  return results;
}

function indexPage(html: string) {
  const template = document.createElement('template');
  template.innerHTML = html;
  return {
    headings: headingsOf(template.content).map((element) => ({
      text: element.textContent!.trim(),
      level: element.tagName.slice(1),
    })),
    blocks: textBlocks(template.content).map((block) => block.text),
  };
}

type Location = { page: number; index: number };
type Destination = Location & { kind: 'heading' | 'match' };

function scrollToMatch(range: Range) {
  for (let element = range.startContainer.parentElement; element; element = element.parentElement) {
    if (
      element.scrollHeight <= element.clientHeight ||
      !/^(auto|scroll|overlay)$/.test(getComputedStyle(element).overflowY)
    )
      continue;
    const bounds = element.getBoundingClientRect();
    const target = range.getClientRects()[0] ?? range.getBoundingClientRect();
    if (target.top >= bounds.top && target.bottom <= bounds.bottom) continue;
    const scale = bounds.height / (element.offsetHeight || 1) || 1;
    element.scrollTop += (target.top - bounds.top) / scale - element.clientHeight / 3;
  }
  const target = range.getClientRects()[0] ?? range.getBoundingClientRect();
  if (target.top < 0 || target.bottom > window.innerHeight)
    window.scrollBy(0, target.top - window.innerHeight / 3);
}

export function LectureNavigation({
  scope,
  selector,
  pages,
  pageIndex,
  readPageIndex,
  disabled = false,
  onNavigate,
  shareHref,
  initialHeading,
}: {
  scope: HTMLElement | RefObject<HTMLElement | null>;
  selector: string;
  pages: readonly (string | null)[];
  pageIndex?: number;
  readPageIndex?(): number;
  disabled?: boolean;
  onNavigate(page: number): void;
  shareHref?(page: number, heading?: number): string;
  initialHeading?: Location;
}) {
  const id = useId();
  const [live, setLive] = useState<{ body: HTMLElement; index: number } | null>(null);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(-1);
  const [pending, setPending] = useState<Destination | null>(null);
  const [copyMessage, setCopyMessage] = useState('');
  const [manualLink, setManualLink] = useState('');
  const manualInput = useRef<HTMLInputElement>(null);
  const fallbackRange = useRef<Range | null>(null);
  const toc = useRef<HTMLDetailsElement>(null);
  const cache = useRef(new Map<string, ReturnType<typeof indexPage>>());

  useEffect(() => {
    const root = scope instanceof HTMLElement ? scope : scope.current;
    if (!root) return;
    let body: HTMLElement | null = null;
    let index = -1;
    const refresh = (records?: MutationRecord[]) => {
      const current = root.querySelector<HTMLElement>(selector);
      const currentIndex = pageIndex ?? readPageIndex?.() ?? 0;
      if (
        !records ||
        current !== body ||
        currentIndex !== index ||
        (current && records.some((record) => current.contains(record.target)))
      ) {
        body = current;
        index = currentIndex;
        setLive(body ? { body, index } : null);
      }
    };
    refresh();
    const observer = new MutationObserver(refresh);
    observer.observe(root, {
      subtree: true,
      childList: true,
      characterData: true,
      attributes: !!readPageIndex,
      ...(readPageIndex ? { attributeFilter: ['data-scene-index'] } : {}),
    });
    return () => observer.disconnect();
  }, [scope, selector, pageIndex, readPageIndex]);

  const indexed = useMemo(() => {
    const next = new Map<string, ReturnType<typeof indexPage>>();
    const indexedPages = pages.map((html) => {
      if (html === null) return null;
      const value = next.get(html) ?? cache.current.get(html) ?? indexPage(html);
      next.set(html, value);
      return value;
    });
    cache.current = next;
    return indexedPages;
  }, [pages]);
  const headings = useMemo(
    () =>
      indexed.flatMap(
        (page, number) =>
          page?.headings.map((heading, index) => ({ ...heading, page: number, index })) ?? [],
      ),
    [indexed],
  );
  const pattern = useMemo(() => {
    const text = query.trim();
    return text ? new RegExp(text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'giu') : null;
  }, [query]);
  const counts = useMemo(
    () =>
      indexed.map((page) =>
        pattern && page
          ? page.blocks.reduce((total, block) => {
              for (const _ of block.matchAll(pattern)) total++;
              return total;
            }, 0)
          : 0,
      ),
    [indexed, pattern],
  );
  const total = counts.reduce((sum, count) => sum + count, 0);
  const position = (ordinal: number): Location | undefined => {
    if (ordinal < 0) return;
    for (const [page, count] of counts.entries()) {
      if (ordinal < count) return { page, index: ordinal };
      ordinal -= count;
    }
  };
  const selected = position(active);
  const matches = useMemo(
    () => (live && pattern ? findMatches(live.body, pattern) : []),
    [live, pattern],
  );
  const selectedRange =
    selected?.page === live?.index && selected ? matches[selected.index] : undefined;

  useEffect(() => {
    if (typeof Highlight === 'undefined' || !CSS.highlights) return;
    CSS.highlights.set(matchHighlight, new Highlight(...matches));
    return () => {
      CSS.highlights.delete(matchHighlight);
    };
  }, [matches]);
  useEffect(() => {
    if (typeof Highlight === 'undefined' || !CSS.highlights) return;
    if (selectedRange) {
      const current = new Highlight(selectedRange);
      current.priority = 1;
      CSS.highlights.set(currentHighlight, current);
    }
    return () => {
      CSS.highlights.delete(currentHighlight);
    };
  }, [selectedRange]);
  useEffect(
    () => () => {
      const selection = window.getSelection();
      if (selection?.rangeCount && selection.getRangeAt(0) === fallbackRange.current)
        selection.removeAllRanges();
      fallbackRange.current = null;
    },
    [matches],
  );

  useEffect(() => {
    if (initialHeading) setPending({ ...initialHeading, kind: 'heading' });
  }, [initialHeading]);
  useEffect(() => {
    if (!manualLink) return;
    manualInput.current?.focus();
    manualInput.current?.select();
  }, [manualLink]);

  useEffect(() => {
    if (!live || !pending || pending.page !== live.index) return;
    const frame = requestAnimationFrame(() => {
      if (!live.body.isConnected) return;
      if (pending.kind === 'heading') {
        const heading = headingsOf(live.body)[pending.index];
        heading?.scrollIntoView({ block: 'center', inline: 'nearest' });
      } else {
        const match = matches[pending.index];
        if (match?.startContainer.isConnected) {
          scrollToMatch(match);
          if (typeof Highlight === 'undefined' || !CSS.highlights) {
            const selection = window.getSelection();
            selection?.removeAllRanges();
            selection?.addRange(match);
            fallbackRange.current = match;
          }
        }
      }
      setPending(null);
    });
    return () => cancelAnimationFrame(frame);
  }, [live, matches, pending]);

  const locate = (target: Destination) => {
    setPending(target);
    onNavigate(target.page);
  };
  const move = (step: number) => {
    if (disabled || !total) return;
    const index = !selected ? (step > 0 ? 0 : total - 1) : (active + step + total) % total;
    const next = position(index)!;
    setActive(index);
    locate({ ...next, kind: 'match' });
  };

  const copy = async (page: number, heading?: number) => {
    if (!shareHref || page < 0) return;
    const link = new URL(shareHref(page, heading), location.origin).href;
    if (heading !== undefined && toc.current) {
      toc.current.open = false;
      toc.current.querySelector('summary')?.focus({ preventScroll: true });
    }
    setManualLink('');
    setCopyMessage('');
    if (navigator.clipboard?.writeText) {
      try {
        await navigator.clipboard.writeText(link);
        setCopyMessage('链接已复制');
        return;
      } catch {
        // A browser may deny clipboard access, including on LAN HTTP.
      }
    }
    const field = document.createElement('textarea');
    field.value = link;
    field.readOnly = true;
    field.className = 'lecture-copy-buffer';
    const previous = document.activeElement;
    document.body.append(field);
    field.focus();
    field.select();
    let copied = false;
    try {
      copied = document.execCommand('copy');
    } catch {
      // The visible address remains usable when clipboard access is unavailable.
    } finally {
      field.remove();
      if (previous instanceof HTMLElement) previous.focus({ preventScroll: true });
    }
    if (copied) setCopyMessage('链接已复制');
    else {
      setManualLink(link);
      if (manualInput.current?.value === link) {
        manualInput.current.focus();
        manualInput.current.select();
      }
      setCopyMessage('请复制下方链接');
    }
  };

  if (!pages.some((html) => html !== null)) return null;
  return (
    <section className="lecture-navigation" aria-label="整篇讲义导航">
      {headings.length > 0 && (
        <details ref={toc}>
          <summary>标题目录 · {headings.length}</summary>
          <nav aria-label="讲义标题">
            <ol>
              {headings.map((heading) => (
                <li key={`${heading.page}:${heading.index}`} data-level={heading.level}>
                  <button
                    type="button"
                    disabled={disabled}
                    onClick={() => {
                      if (toc.current) {
                        toc.current.open = false;
                        toc.current.querySelector('summary')?.focus({ preventScroll: true });
                      }
                      locate({ page: heading.page, index: heading.index, kind: 'heading' });
                    }}
                  >
                    {pages.length > 1 && <small>第 {heading.page + 1} 页 · </small>}
                    {heading.text}
                  </button>
                  {shareHref && (
                    <button
                      className="lecture-copy-heading"
                      type="button"
                      aria-label={`复制第 ${heading.page + 1} 页标题链接：${heading.text}`}
                      onClick={() => void copy(heading.page, heading.index)}
                    >
                      复制链接
                    </button>
                  )}
                </li>
              ))}
            </ol>
          </nav>
        </details>
      )}
      {shareHref && (
        <div className="lecture-share">
          <button type="button" onClick={() => void copy(pageIndex ?? readPageIndex?.() ?? 0)}>
            复制本页链接
          </button>
          <span role="status">{copyMessage}</span>
          {manualLink && (
            <input
              ref={manualInput}
              aria-label="讲义分享链接"
              readOnly
              value={manualLink}
              onFocus={(event) => event.currentTarget.select()}
            />
          )}
        </div>
      )}
      <div className="lecture-find" role="search" aria-label="整篇讲义查找">
        <label htmlFor={id}>正文查找</label>
        <input
          id={id}
          type="search"
          maxLength={200}
          value={query}
          placeholder="查找所有页"
          onChange={(event) => {
            setQuery(event.target.value);
            setActive(-1);
            setPending(null);
          }}
          onKeyDown={(event) => {
            if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
            event.preventDefault();
            move(event.shiftKey ? -1 : 1);
          }}
        />
        <button type="button" disabled={disabled || !total} onClick={() => move(-1)}>
          上一处
        </button>
        <button type="button" disabled={disabled || !total} onClick={() => move(1)}>
          下一处
        </button>
        <output aria-live="polite">
          {query.trim()
            ? total
              ? selected
                ? `${active + 1} / ${total}${pages.length > 1 ? ` · 第 ${selected.page + 1} 页` : ''}`
                : `找到 ${total} 处`
              : '未找到'
            : ''}
        </output>
      </div>
    </section>
  );
}
