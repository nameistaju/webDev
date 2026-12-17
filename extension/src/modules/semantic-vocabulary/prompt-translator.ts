import { SEMANTIC_VOCABULARY_CATALOG, type SemanticVocabularyEntry } from './vocabulary-catalog.js';

export interface VocabularySearchMatch {
  readonly entry: SemanticVocabularyEntry;
  readonly score: number;
  readonly matchedAlias?: string;
}

export interface PromptTranslationContext {
  readonly selector?: string;
  readonly measuredSize?: string;
  readonly domain?: string;
  readonly colors?: readonly string[];
  readonly fonts?: readonly string[];
}

export interface PromptTranslationResult {
  readonly query: string;
  readonly matches: readonly VocabularySearchMatch[];
  readonly proPrompt: string;
}

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, ' ')
    .split(/\s+/)
    .filter((tok) => tok.length >= 2);
}

export function searchVocabulary(query: string, limit = 8): readonly VocabularySearchMatch[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];

  const tokens = tokenize(q);
  const scored: VocabularySearchMatch[] = [];

  for (const entry of SEMANTIC_VOCABULARY_CATALOG) {
    let score = 0;
    let matchedAlias: string | undefined;

    const termLower = entry.term.toLowerCase();
    const defLower = entry.definition.toLowerCase();
    const catLower = entry.category.toLowerCase();

    if (termLower === q) score += 120;
    else if (termLower.includes(q)) score += 70;

    for (const alias of entry.aliases) {
      const aLower = alias.toLowerCase();
      if (aLower === q) {
        score += 110;
        matchedAlias = alias;
      } else if (q.includes(aLower) || aLower.includes(q)) {
        score += 65;
        matchedAlias ??= alias;
      }
    }

    if (defLower.includes(q)) score += 30;
    if (catLower.includes(q)) score += 20;

    for (const tok of tokens) {
      if (termLower.includes(tok)) score += 18;
      if (entry.aliases.some((a) => a.toLowerCase().includes(tok))) {
        score += 15;
        matchedAlias ??= entry.aliases.find((a) => a.toLowerCase().includes(tok));
      }
      if (defLower.includes(tok)) score += 8;
    }

    if (score > 0) {
      scored.push({
        entry,
        score,
        ...(matchedAlias ? { matchedAlias } : {}),
      });
    }
  }

  return scored.sort((a, b) => b.score - a.score).slice(0, limit);
}

export function translatePlainEnglishToPrompt(
  query: string,
  context?: PromptTranslationContext,
): PromptTranslationResult {
  const trimmed = query.trim();
  const matches = searchVocabulary(trimmed, 4);

  const target = context?.selector
    ? `\`${context.selector}\`${context.measuredSize ? ` (currently ${context.measuredSize})` : ''}`
    : context?.domain
      ? `the UI on ${context.domain}`
      : 'the target UI component';

  if (matches.length === 0) {
    return {
      query: trimmed,
      matches: [],
      proPrompt: `Refine ${target} to address: "${trimmed}". Preserve measured colors, typography, and layout spacing without introducing arbitrary defaults.`,
    };
  }

  const primary = matches[0]!.entry;
  const secondary = matches.slice(1, 3).map((m) => m.entry);

  const parts: string[] = [primary.promptTemplate.replaceAll('{{target}}', target)];

  if (secondary.length > 0) {
    parts.push(
      `Also incorporate ${secondary.map((s) => `**${s.term}**`).join(' and ')} where applicable.`,
    );
  }

  const contextHints: string[] = [];
  if (context?.colors && context.colors.length > 0) {
    contextHints.push(`measured palette (${context.colors.slice(0, 4).join(', ')})`);
  }
  if (context?.fonts && context.fonts.length > 0) {
    contextHints.push(`fonts (${context.fonts.slice(0, 2).join(', ')})`);
  }
  if (contextHints.length > 0) {
    parts.push(`Ground all styling in the ${contextHints.join(' and ')}.`);
  }

  if (primary.cssRecipe) {
    parts.push(`Reference CSS pattern: \`${primary.cssRecipe}\``);
  }

  return {
    query: trimmed,
    matches,
    proPrompt: parts.join(' '),
  };
}
