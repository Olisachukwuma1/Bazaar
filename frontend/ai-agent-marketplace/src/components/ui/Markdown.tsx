import React from 'react';

export interface MarkdownProps {
  /** Markdown source text. Raw HTML is never rendered. */
  content: string;
  /** Optional extra class names for the wrapper element. */
  className?: string;
}

type Token =
  | { type: 'heading'; level: 1 | 2 | 3 | 4 | 5 | 6; text: string }
  | { type: 'paragraph'; text: string }
  | { type: 'list'; ordered: boolean; items: string[] }
  | { type: 'codeblock'; text: string };

const ALLOWED_PROTOCOLS = ['http:', 'https:', 'mailto:'];

/**
 * Returns a safe href for the given raw URL, or null when the URL is not
 * allowed (e.g. javascript:, data:, vbscript:, or malformed input).
 */
export function sanitizeUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  // Reject control characters and whitespace obfuscation used to smuggle schemes.
  // eslint-disable-next-line no-control-regex
  const cleaned = trimmed.replace(/[\u0000-\u001F\u007F\s]+/g, '');

  // Relative URLs (no scheme) are allowed.
  const schemeMatch = /^([a-zA-Z][a-zA-Z0-9+.-]*):/.exec(cleaned);
  if (!schemeMatch) {
    // Disallow protocol-relative URLs like //evil.com
    if (cleaned.startsWith('//')) return null;
    return trimmed;
  }

  const scheme = `${schemeMatch[1].toLowerCase()}:`;
  if (!ALLOWED_PROTOCOLS.includes(scheme)) return null;

  try {
    // Validate with the URL parser when a base is available.
    const parsed = new URL(trimmed, 'https://example.invalid');
    if (!ALLOWED_PROTOCOLS.includes(parsed.protocol)) return null;
    return trimmed;
  } catch {
    return null;
  }
}

function isExternalUrl(url: string): boolean {
  return /^https?:\/\//i.test(url.trim());
}

/**
 * Renders inline markdown (bold, italic, inline code, links) as React nodes.
 * All text is escaped by React; raw HTML is never interpreted.
 */
function renderInline(text: string, keyPrefix: string): React.ReactNode[] {
  const nodes: React.ReactNode[] = [];
  let remaining = text;
  let index = 0;

  const pushText = (value: string) => {
    if (value) nodes.push(value);
  };

  while (remaining.length > 0) {
    // Inline code: `code`
    const codeMatch = /^`([^`]+)`/.exec(remaining);
    if (codeMatch) {
      nodes.push(
        <code key={`${keyPrefix}-code-${index}`} className="md-inline-code">
          {codeMatch[1]}
        </code>,
      );
      remaining = remaining.slice(codeMatch[0].length);
      index += 1;
      continue;
    }

    // Links: [label](url)
    const linkMatch = /^\[([^\]]+)\]\(([^)\s]+)\)/.exec(remaining);
    if (linkMatch) {
      const label = linkMatch[1];
      const safeHref = sanitizeUrl(linkMatch[2]);
      if (safeHref) {
        const external = isExternalUrl(safeHref);
        nodes.push(
          <a
            key={`${keyPrefix}-link-${index}`}
            href={safeHref}
            rel="noopener nofollow"
            target="_blank"
            className="md-link"
          >
            {renderInline(label, `${keyPrefix}-link-${index}-label`)}
          </a>,
        );
      } else {
        // Unsafe URL: render the label as plain text, drop the link.
        pushText(label);
      }
      remaining = remaining.slice(linkMatch[0].length);
      index += 1;
      continue;
    }

    // Bold: **text** or __text__
    const boldMatch = /^(\*\*|__)(.+?)\1/.exec(remaining);
    if (boldMatch) {
      nodes.push(
        <strong key={`${keyPrefix}-bold-${index}`}>
          {renderInline(boldMatch[2], `${keyPrefix}-bold-${index}`)}
        </strong>,
      );
      remaining = remaining.slice(boldMatch[0].length);
      index += 1;
      continue;
    }

    // Italic: *text* or _text_
    const italicMatch = /^(\*|_)([^*_]+?)\1/.exec(remaining);
    if (italicMatch) {
      nodes.push(
        <em key={`${keyPrefix}-italic-${index}`}>
          {renderInline(italicMatch[2], `${keyPrefix}-italic-${index}`)}
        </em>,
      );
      remaining = remaining.slice(italicMatch[0].length);
      index += 1;
      continue;
    }

    // Plain text up to the next potential markdown marker.
    const nextMarker = remaining.slice(1).search(/[`*_[\]]/);
    if (nextMarker === -1) {
      pushText(remaining);
      remaining = '';
    } else {
      const cut = nextMarker + 1;
      pushText(remaining.slice(0, cut));
      remaining = remaining.slice(cut);
    }
  }

  return nodes;
}

function parseBlocks(source: string): Token[] {
  const lines = source.replace(/\r\n?/g, '\n').split('\n');
  const tokens: Token[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];

    // Fenced code block
    if (/^```/.test(line.trim())) {
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !/^```/.test(lines[i].trim())) {
        codeLines.push(lines[i]);
        i += 1;
      }
      i += 1; // skip closing fence
      tokens.push({ type: 'codeblock', text: codeLines.join('\n') });
      continue;
    }

    // Blank line
    if (line.trim() === '') {
      i += 1;
      continue;
    }

    // Heading
    const headingMatch = /^(#{1,6})\s+(.*)$/.exec(line.trim());
    if (headingMatch) {
      const level = headingMatch[1].length as 1 | 2 | 3 | 4 | 5 | 6;
      tokens.push({ type: 'heading', level, text: headingMatch[2].trim() });
      i += 1;
      continue;
    }

    // Unordered list
    if (/^\s*[-*+]\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*[-*+]\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*[-*+]\s+/, '').trim());
        i += 1;
      }
      tokens.push({ type: 'list', ordered: false, items });
      continue;
    }

    // Ordered list
    if (/^\s*\d+\.\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*\d+\.\s+/, '').trim());
        i += 1;
      }
      tokens.push({ type: 'list', ordered: true, items });
      continue;
    }

    // Paragraph: collect until blank line or block start
    const paragraphLines: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim() !== '' &&
      !/^```/.test(lines[i].trim()) &&
      !/^#{1,6}\s+/.test(lines[i].trim()) &&
      !/^\s*[-*+]\s+/.test(lines[i]) &&
      !/^\s*\d+\.\s+/.test(lines[i])
    ) {
      paragraphLines.push(lines[i].trim());
      i += 1;
    }
    tokens.push({ type: 'paragraph', text: paragraphLines.join(' ') });
  }

  return tokens;
}

/**
 * Sanitised Markdown renderer.
 *
 * Supports an allow-listed subset: headings, bold, italic, lists, inline code,
 * fenced code blocks, and links. Raw HTML is never rendered (it is escaped as
 * plain text), unsafe URL schemes are rejected, and all anchors receive
 * rel="noopener nofollow" and target="_blank".
 */
export const Markdown: React.FC<MarkdownProps> = ({ content, className }) => {
  const tokens = React.useMemo(() => parseBlocks(content ?? ''), [content]);

  return (
    <div className={className ? `md-content ${className}` : 'md-content'}>
      {tokens.map((token, idx) => {
        const key = `md-block-${idx}`;
        switch (token.type) {
          case 'heading': {
            const Tag = `h${token.level}` as keyof JSX.IntrinsicElements;
            return <Tag key={key}>{renderInline(token.text, key)}</Tag>;
          }
          case 'paragraph':
            return <p key={key}>{renderInline(token.text, key)}</p>;
          case 'list': {
            const ListTag = token.ordered ? 'ol' : 'ul';
            return (
              <ListTag key={key}>
                {token.items.map((item, itemIdx) => (
                  <li key={`${key}-item-${itemIdx}`}>
                    {renderInline(item, `${key}-item-${itemIdx}`)}
                  </li>
                ))}
              </ListTag>
            );
          }
          case 'codeblock':
            return (
              <pre key={key} className="md-code-block">
                <code>{token.text}</code>
              </pre>
            );
          default:
            return null;
        }
      })}
    </div>
  );
};

export default Markdown;