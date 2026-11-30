import { Fragment } from 'react';

function inline(text, keyBase) {
  const out = [];
  const re = /(\*\*[^*]+\*\*|`[^`]+`)/g;
  let last = 0;
  let m;
  let i = 0;
  while ((m = re.exec(text)) !== null) {
    if (m.index > last) out.push(text.slice(last, m.index));
    const tok = m[0];
    if (tok.startsWith('**')) out.push(<strong key={`${keyBase}-${i++}`}>{tok.slice(2, -2)}</strong>);
    else out.push(<code key={`${keyBase}-${i++}`} className="rounded bg-slate-200/70 px-1 py-0.5 text-[0.85em]">{tok.slice(1, -1)}</code>);
    last = m.index + tok.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

function renderText(text, key) {
  const lines = text.split('\n');
  const blocks = [];
  let list = null;
  let para = [];
  const flushPara = () => {
    if (para.length) {
      blocks.push(<p key={`p${blocks.length}`} className="my-1.5">{inline(para.join(' '), `p${blocks.length}`)}</p>);
      para = [];
    }
  };
  const flushList = () => {
    if (list) {
      const Tag = list.ordered ? 'ol' : 'ul';
      const idx = blocks.length;
      blocks.push(
        <Tag key={`l${idx}`} className={`my-1.5 ml-5 ${list.ordered ? 'list-decimal' : 'list-disc'}`}>
          {list.items.map((it, i) => <li key={i}>{inline(it, `li${idx}-${i}`)}</li>)}
        </Tag>
      );
      list = null;
    }
  };
  lines.forEach((line) => {
    const ul = /^\s*[-*]\s+(.*)$/.exec(line);
    const ol = /^\s*\d+[.)]\s+(.*)$/.exec(line);
    const h = /^(#{1,4})\s+(.*)$/.exec(line);
    if (ul || ol) {
      flushPara();
      const ordered = !!ol;
      if (!list || list.ordered !== ordered) { flushList(); list = { ordered, items: [] }; }
      list.items.push((ul || ol)[1]);
    } else if (h) {
      flushPara(); flushList();
      blocks.push(<div key={`h${blocks.length}`} className="mb-1 mt-2 font-semibold">{inline(h[2], `h${blocks.length}`)}</div>);
    } else if (!line.trim()) {
      flushPara(); flushList();
    } else {
      flushList();
      para.push(line.trim());
    }
  });
  flushPara(); flushList();
  return <Fragment key={key}>{blocks}</Fragment>;
}

/** Tiny markdown renderer: code blocks, bold, inline code, lists, headings. */
export default function Markdown({ text }) {
  const parts = String(text || '').split('```');
  return (
    <div className="text-sm leading-relaxed">
      {parts.map((part, i) => {
        if (i % 2 === 1) {
          const nl = part.indexOf('\n');
          const code = nl >= 0 && !/\s/.test(part.slice(0, nl).trim()) ? part.slice(nl + 1) : part;
          return <pre key={i} className="my-2 overflow-x-auto rounded-lg bg-slate-900 p-3 text-xs text-slate-100"><code>{code.replace(/\n$/, '')}</code></pre>;
        }
        return renderText(part, i);
      })}
    </div>
  );
}
