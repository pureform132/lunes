import type { ReactNode } from 'react';

type Block =
  | { type: 'paragraph'; text: string }
  | { type: 'heading'; level: number; text: string }
  | { type: 'code'; text: string; lang?: string }
  | { type: 'list'; ordered: boolean; items: string[] };

function parseMarkdown(source: string): Block[] {
  const lines = source.replace(/\r\n/g, '\n').split('\n');
  const blocks: Block[] = [];
  let paragraph: string[] = [];
  let list: { ordered: boolean; items: string[] } | null = null;

  const flushParagraph = (): void => {
    if (paragraph.length > 0) {
      blocks.push({ type: 'paragraph', text: paragraph.join('\n') });
      paragraph = [];
    }
  };
  const flushList = (): void => {
    if (list) {
      blocks.push({ type: 'list', ordered: list.ordered, items: list.items });
      list = null;
    }
  };

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    if (/^```/.test(line.trim())) {
      flushParagraph();
      flushList();
      const lang = line.trim().slice(3).trim() || undefined;
      const code: string[] = [];
      index += 1;
      while (index < lines.length && !/^```/.test(lines[index].trim())) {
        code.push(lines[index]);
        index += 1;
      }
      blocks.push({ type: 'code', text: code.join('\n'), lang });
      continue;
    }
    if (!line.trim()) {
      flushParagraph();
      flushList();
      continue;
    }
    const heading = /^(#{1,3})\s+(.*)$/.exec(line);
    if (heading) {
      flushParagraph();
      flushList();
      blocks.push({ type: 'heading', level: heading[1].length, text: heading[2] });
      continue;
    }
    const ordered = /^\s*\d+[.)]\s+/.exec(line);
    const bullet = /^\s*[-*•]\s+/.exec(line);
    if (ordered || bullet) {
      flushParagraph();
      const isOrdered = Boolean(ordered);
      if (!list || list.ordered !== isOrdered) {
        flushList();
        list = { ordered: isOrdered, items: [] };
      }
      list.items.push(line.replace(ordered ? /^\s*\d+[.)]\s+/ : /^\s*[-*•]\s+/, ''));
      continue;
    }
    flushList();
    paragraph.push(line);
  }
  flushParagraph();
  flushList();
  return blocks;
}

const FILE_EXTENSIONS = 'tsx?|jsx?|mjs|cjs|jsonc?|md|txt|py|rs|go|java|kt|swift|c|cc|cpp|h|hpp|cs|css|scss|html|vue|svelte|yml|yaml|toml|xml|sql|sh|bash|ps1|bat|cmd|exe|lock|env|log|csv|pdf|png|jpe?g|gif|svg|webp';
const FILE_PATTERN = new RegExp(`^[\\w.-]+\\.(?:${FILE_EXTENSIONS})(?::\\d+(?::\\d+)?)?$`);
const INLINE_RE = new RegExp(
  `(\\*\\*[^*]+\\*\\*|\`[^\`]+\`|https?:\\/\\/[^\\s<>()\\[\\]"']+|\\b[\\w.-]+\\.(?:${FILE_EXTENSIONS})(?::\\d+(?::\\d+)?)?\\b)`,
  'g',
);

function inline(text: string, keyPrefix: string): ReactNode[] {
  const pieces = text.split(INLINE_RE);
  return pieces.filter(Boolean).map((piece, index) => {
    const key = `${keyPrefix}-${index}`;
    if (piece.startsWith('**') && piece.endsWith('**')) {
      return <strong key={key}>{piece.slice(2, -2)}</strong>;
    }
    if (piece.startsWith('`') && piece.endsWith('`')) {
      return <code key={key}>{piece.slice(1, -1)}</code>;
    }
    if (/^https?:\/\//.test(piece)) {
      return (
        <a key={key} className="rich-link" href={piece} target="_blank" rel="noreferrer">
          {piece}
        </a>
      );
    }
    if (FILE_PATTERN.test(piece)) {
      return (
        <span key={key} className="rich-file">
          {piece}
        </span>
      );
    }
    return piece;
  });
}

export function RichText({ text, className = '' }: { text: string; className?: string }) {
  const blocks = parseMarkdown(text);
  return (
    <div className={`rich ${className}`.trim()}>
      {blocks.map((block, index) => {
        const key = `block-${index}`;
        if (block.type === 'code') {
          return (
            <pre className="rich-code" key={key} data-lang={block.lang}>
              <code>{block.text}</code>
            </pre>
          );
        }
        if (block.type === 'heading') {
          if (block.level === 1) return <h2 key={key}>{inline(block.text, key)}</h2>;
          if (block.level === 2) return <h3 key={key}>{inline(block.text, key)}</h3>;
          return <h4 key={key}>{inline(block.text, key)}</h4>;
        }
        if (block.type === 'list') {
          const items = block.items.map((item, itemIndex) => (
            <li key={`${key}-${itemIndex}`}>{inline(item, `${key}-${itemIndex}`)}</li>
          ));
          return block.ordered ? <ol key={key}>{items}</ol> : <ul key={key}>{items}</ul>;
        }
        return (
          <p key={key} className="rich-paragraph">
            {inline(block.text, key)}
          </p>
        );
      })}
    </div>
  );
}
