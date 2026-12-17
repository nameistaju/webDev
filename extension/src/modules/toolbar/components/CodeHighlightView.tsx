import { useMemo } from 'react';

export type CodeLanguage = 'html' | 'css' | 'tsx' | 'ts' | 'json' | 'md';

export interface CodeToken {
  readonly text: string;
  readonly kind:
    | 'plain'
    | 'tag'
    | 'attr'
    | 'string'
    | 'keyword'
    | 'selector'
    | 'property'
    | 'value'
    | 'comment'
    | 'punct';
}

const MAX_HIGHLIGHT_CHARS = 32_000;

export function tokenizeCodeLine(line: string, language: CodeLanguage): readonly CodeToken[] {
  if (language === 'md' || language === ('plain' as never)) {
    return [{ text: line, kind: 'plain' }];
  }

  const tokens: CodeToken[] = [];
  let rest = line;

  while (rest.length > 0) {
    if (language === 'html') {
      const comment = /^<!--[\s\S]*?-->/.exec(rest);
      if (comment) {
        tokens.push({ text: comment[0], kind: 'comment' });
        rest = rest.slice(comment[0].length);
        continue;
      }
      const doctypeOrTag = /^(<\/?)([a-zA-Z0-9:-]+)/.exec(rest);
      if (doctypeOrTag && doctypeOrTag[1] && doctypeOrTag[2]) {
        tokens.push({ text: doctypeOrTag[1], kind: 'punct' });
        tokens.push({ text: doctypeOrTag[2], kind: 'tag' });
        rest = rest.slice(doctypeOrTag[0].length);
        continue;
      }
      const tagClose = /^(\/?>)/.exec(rest);
      if (tagClose) {
        tokens.push({ text: tagClose[0], kind: 'punct' });
        rest = rest.slice(tagClose[0].length);
        continue;
      }
      const attrEq = /^(\s+)([a-zA-Z0-9:-]+)(=)/.exec(rest);
      if (attrEq && attrEq[1] && attrEq[2] && attrEq[3]) {
        tokens.push({ text: attrEq[1], kind: 'plain' });
        tokens.push({ text: attrEq[2], kind: 'attr' });
        tokens.push({ text: attrEq[3], kind: 'punct' });
        rest = rest.slice(attrEq[0].length);
        continue;
      }
    }

    if (language === 'css') {
      const comment = /^\/\*[\s\S]*?\*\//.exec(rest);
      if (comment) {
        tokens.push({ text: comment[0], kind: 'comment' });
        rest = rest.slice(comment[0].length);
        continue;
      }
      const atRule = /^@[a-zA-Z-]+/.exec(rest);
      if (atRule) {
        tokens.push({ text: atRule[0], kind: 'keyword' });
        rest = rest.slice(atRule[0].length);
        continue;
      }
      const prop = /^(\s*)((?:--)?[a-zA-Z][a-zA-Z0-9-]*)(\s*:)/.exec(rest);
      if (prop && prop[2] && prop[3]) {
        if (prop[1]) tokens.push({ text: prop[1], kind: 'plain' });
        tokens.push({ text: prop[2], kind: 'property' });
        tokens.push({ text: prop[3], kind: 'punct' });
        rest = rest.slice(prop[0].length);
        const val = /^([^;{}]+)(;?)/.exec(rest);
        if (val) {
          if (val[1]) tokens.push({ text: val[1], kind: 'value' });
          if (val[2]) tokens.push({ text: val[2], kind: 'punct' });
          rest = rest.slice(val[0].length);
        }
        continue;
      }
      const selector = /^([.:#]?[a-zA-Z0-9_-]+(?:\([^)]*\))?)(\s*\{)/.exec(rest);
      if (selector && selector[1] && selector[2]) {
        tokens.push({ text: selector[1], kind: 'selector' });
        tokens.push({ text: selector[2], kind: 'punct' });
        rest = rest.slice(selector[0].length);
        continue;
      }
    }

    const str =
      /^("[^"\\]*(?:\\.[^"\\]*)*"|'[^'\\]*(?:\\.[^'\\]*)*'|`[^`\\]*(?:\\.[^`\\]*)*`)/.exec(rest);
    if (str) {
      tokens.push({ text: str[0], kind: 'string' });
      rest = rest.slice(str[0].length);
      continue;
    }

    if (language === 'ts' || language === 'tsx') {
      const lineComment = /^\/\/.*$/.exec(rest);
      if (lineComment) {
        tokens.push({ text: lineComment[0], kind: 'comment' });
        break;
      }
      const kw =
        /^\b(import|export|from|const|let|type|interface|return|function|default|if|else|true|false|null)\b/.exec(
          rest,
        );
      if (kw) {
        tokens.push({ text: kw[0], kind: 'keyword' });
        rest = rest.slice(kw[0].length);
        continue;
      }
    }

    const nextSpecial = rest.slice(1).search(/[<"'/`@{}():;]|\/\//);
    const takeLen = nextSpecial === -1 ? rest.length : nextSpecial + 1;
    tokens.push({ text: rest.slice(0, takeLen), kind: 'plain' });
    rest = rest.slice(takeLen);
  }

  return tokens;
}

function tokenClassName(kind: CodeToken['kind'], isDark: boolean): string {
  switch (kind) {
    case 'tag':
    case 'selector':
      return isDark ? 'text-sky-300' : 'text-sky-700';
    case 'attr':
    case 'property':
      return isDark ? 'text-violet-300' : 'text-violet-700';
    case 'string':
    case 'value':
      return isDark ? 'text-amber-300' : 'text-amber-700';
    case 'keyword':
      return isDark ? 'text-pink-300' : 'text-pink-700';
    case 'comment':
      return isDark ? 'text-zinc-500 italic' : 'text-zinc-400 italic';
    case 'punct':
      return isDark ? 'text-zinc-400' : 'text-zinc-500';
    default:
      return isDark ? 'text-zinc-200' : 'text-zinc-800';
  }
}

export function CodeHighlightView({
  code,
  language,
  isDark = true,
  showLineNumbers = false,
  testId,
  className = '',
}: {
  readonly code: string;
  readonly language: CodeLanguage;
  readonly isDark?: boolean;
  readonly showLineNumbers?: boolean;
  readonly testId?: string;
  readonly className?: string;
}) {
  const { lines, truncated } = useMemo(() => {
    const sliced = code.length > MAX_HIGHLIGHT_CHARS ? code.slice(0, MAX_HIGHLIGHT_CHARS) : code;
    const rawLines = sliced.split('\n');
    return {
      lines: rawLines.map((line) => tokenizeCodeLine(line, language)),
      truncated: code.length > MAX_HIGHLIGHT_CHARS,
    };
  }, [code, language]);

  return (
    <pre
      data-testid={testId}
      className={`overflow-auto font-mono text-[10.5px] leading-relaxed ${
        isDark ? 'bg-zinc-950/90 text-zinc-200' : 'bg-zinc-50 text-zinc-800'
      } ${className}`}
    >
      <code>
        {lines.map((tokens, idx) => (
          <div key={idx} className="whitespace-pre">
            {showLineNumbers && (
              <span
                className={`mr-3 inline-block w-7 select-none text-right text-[9.5px] ${
                  isDark ? 'text-zinc-600' : 'text-zinc-400'
                }`}
              >
                {idx + 1}
              </span>
            )}
            {tokens.length === 0
              ? ' '
              : tokens.map((tok, tIdx) => (
                  <span key={tIdx} className={tokenClassName(tok.kind, isDark)}>
                    {tok.text}
                  </span>
                ))}
          </div>
        ))}
        {truncated && (
          <div className="mt-1 text-[10px] text-amber-400">
            Preview truncated at 32 KB — full source included in download & copy.
          </div>
        )}
      </code>
    </pre>
  );
}
