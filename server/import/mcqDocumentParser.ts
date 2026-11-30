import type {
  ExtractedImportQuestion,
  ImportValidationStatus,
  LicenseCategory,
} from '../../src/types.ts';
import { computeStemContentHash } from './duplicateDetector.ts';

interface RawParsedOption {
  label: string;
  labelType: 'letter' | 'number';
  ordinal: number; // 0-based expected index from label (A->0, 1->0)
  text: string;
}

interface RawParsedQuestion {
  questionNumber: string;
  stemLines: string[];
  options: RawParsedOption[];
  rawAnswerText: string;
  explanationLines: string[];
  sourcePage: number | null;
}

export interface DocumentParseOutput {
  questions: ExtractedImportQuestion[];
  unparsedBlocksCount: number;
  unparsedSample: string;
  warnings: string[];
}

const PAGE_MARKER_RE = /^\[\[PAGE:(\d+)\]\]$/;

// Section heading detectors for detached Answer Keys & Explanations
const ANSWER_KEY_HEADING_RE =
  /^(?:section\s+[a-z0-9]+[:\-\s]*)?(?:answer\s*keys?|correct\s*answers?|answers?\s*section|key\s*to\s*questions?|answer\s*sheet|answers?\s*(?:&|and)\s*explanations?|answers?\s*(?:&|and)\s*solutions?)\s*[:\-–—]?\s*$/i;

const EXPLANATION_HEADING_RE =
  /^(?:section\s+[a-z0-9]+[:\-\s]*)?(?:explanations?|detailed\s*explanations?|solutions?|rationales?|answer\s*explanations?)\s*[:\-–—]?\s*$/i;

// Inline answer / explanation line detectors
const INLINE_ANSWER_RE =
  /^(?:correct\s*answer|correct\s*ans\.?|correct\s*option|answer\s*key|answer|ans\.?|key)\s*[:\-–—=]\s*(.+)$/i;

const INLINE_EXPLANATION_RE =
  /^(?:explanation|rationale|justification|solution|detailed\s*explanation|reason|exp\.?)\s*[:\-–—]\s*(.*)$/i;

// Explicit Question Header patterns:
// Format A: "Question: ...", "Question 1: ...", "Question No. 1: ..."
// Format C: "Q.1 ...", "Q1. ...", "Q 1) ...", "Q-1 ...", "Q: ..."
// Format B: "1. ...", "1) ...", "(1) ..."
const EXPLICIT_Q_WORD_RE =
  /^(?:question(?:\s*no\.?)?\s*(\d+)?|q\.?\s*(?:no\.?\s*)?(\d+)|q)\s*(?:[:.)\-–—]\s*|\s+|$)(.*)$/i;

const NUMERIC_Q_RE = /^(?:(\d{1,4})[.)]|\((\d{1,4})\))\s*(.*)$/;

// Lettered option patterns: A) / a) / A. / a. / (A) / (a) / [A] / Option A:
const LETTER_OPTION_RE =
  /^(?:option\s+([a-h])\s*[:.)\-]|([a-h])[.)]|\(([a-h])\)|\[([a-h])\])\s+(.*)$/i;

// Numbered option patterns: (1) / [1] / 1) / 1.
const NUMBER_OPTION_PARENS_RE = /^(?:\(([1-8])\)|\[([1-8])\])\s+(.*)$/;
const NUMBER_OPTION_SIMPLE_RE = /^([1-8])[.)]\s+(.*)$/;

function letterToIndex(ch: string): number {
  return ch.toUpperCase().charCodeAt(0) - 65;
}

/**
 * Splits a single line containing multiple same-line options into individual option items.
 * Handles:
 *  - "A) Reduce friction   B) Increase friction   C) Increase temperature   D) Reduce lubrication"
 *  - "a. One  b. Two  c. Three  d. Four"
 *  - "(1) Reduce friction (2) Increase friction (3) Increase temperature (4) Reduce lubrication"
 *  - "(a) One (b) Two (c) Three (d) Four"
 */
function trySplitInlineOptions(line: string, allowNumeric: boolean): RawParsedOption[] | null {
  const trimmed = line.trim();
  if (trimmed.length < 6) return null;

  // Pattern 1: Lettered inline markers: A) / a) / A. / a. / (A) / (a) / [A]
  const letterMarkerRe =
    /(?:^|\s+)(?:\(([a-h])\)|\[([a-h])\]|([a-h])[.)])\s+/gi;
  const letterMatches: Array<{ index: number; end: number; label: string; ordinal: number }> = [];
  let m: RegExpExecArray | null;
  while ((m = letterMarkerRe.exec(trimmed)) !== null) {
    const ch = (m[1] || m[2] || m[3] || '').toUpperCase();
    if (!ch) continue;
    letterMatches.push({
      index: m.index,
      end: m.index + m[0].length,
      label: ch,
      ordinal: letterToIndex(ch),
    });
  }

  if (letterMatches.length >= 2) {
    // Verify roughly ascending sequence starting at A or B (or continuing sequential letters)
    let sequentialCount = 0;
    for (let i = 1; i < letterMatches.length; i += 1) {
      if (letterMatches[i].ordinal === letterMatches[i - 1].ordinal + 1) {
        sequentialCount += 1;
      }
    }
    if (sequentialCount >= 1 && letterMatches[0].index <= 2) {
      const results: RawParsedOption[] = [];
      for (let i = 0; i < letterMatches.length; i += 1) {
        const start = letterMatches[i].end;
        const end = i + 1 < letterMatches.length ? letterMatches[i + 1].index : trimmed.length;
        const text = trimmed.slice(start, end).trim();
        if (text) {
          results.push({
            label: letterMatches[i].label,
            labelType: 'letter',
            ordinal: letterMatches[i].ordinal,
            text,
          });
        }
      }
      if (results.length >= 2) return results;
    }
  }

  // Pattern 2: Numbered inline markers: (1) ... (2) ... (3) ... (4) ... or [1] ... [2] ...
  if (allowNumeric) {
    const numMarkerRe = /(?:^|\s+)(?:\(([1-8])\)|\[([1-8])\])\s+/g;
    const numMatches: Array<{ index: number; end: number; label: string; ordinal: number }> = [];
    while ((m = numMarkerRe.exec(trimmed)) !== null) {
      const digit = m[1] || m[2] || '';
      if (!digit) continue;
      numMatches.push({
        index: m.index,
        end: m.index + m[0].length,
        label: digit,
        ordinal: Number(digit) - 1,
      });
    }
    if (numMatches.length >= 2 && numMatches[0].index <= 2) {
      let sequentialCount = 0;
      for (let i = 1; i < numMatches.length; i += 1) {
        if (numMatches[i].ordinal === numMatches[i - 1].ordinal + 1) {
          sequentialCount += 1;
        }
      }
      if (sequentialCount >= 1) {
        const results: RawParsedOption[] = [];
        for (let i = 0; i < numMatches.length; i += 1) {
          const start = numMatches[i].end;
          const end = i + 1 < numMatches.length ? numMatches[i + 1].index : trimmed.length;
          const text = trimmed.slice(start, end).trim();
          if (text) {
            results.push({
              label: numMatches[i].label,
              labelType: 'number',
              ordinal: numMatches[i].ordinal,
              text,
            });
          }
        }
        if (results.length >= 2) return results;
      }
    }
  }

  return null;
}

function tryMatchSingleOption(
  line: string,
  activeQuestion: RawParsedQuestion | null
): RawParsedOption | null {
  const trimmed = line.trim();

  const letterMatch = trimmed.match(LETTER_OPTION_RE);
  if (letterMatch) {
    const ch = (letterMatch[1] || letterMatch[2] || letterMatch[3] || letterMatch[4] || '').toUpperCase();
    const text = (letterMatch[5] || '').trim();
    const ordinal = letterToIndex(ch);
    // Avoid matching single-letter words like "I. Introduction" unless we're in an active question
    if (ordinal >= 0 && ordinal <= 7 && (activeQuestion !== null || ordinal <= 3)) {
      // If active question has no options yet and letter isn't 'A', be cautious unless option explicitly says "Option B:"
      if (activeQuestion && activeQuestion.options.length === 0 && ordinal > 0 && !letterMatch[1]) {
        return null;
      }
      return {
        label: ch,
        labelType: 'letter',
        ordinal,
        text,
      };
    }
  }

  // Numbered options in parens/brackets: (1) Text / [1] Text
  const parenNum = trimmed.match(NUMBER_OPTION_PARENS_RE);
  if (parenNum && activeQuestion !== null) {
    const num = Number(parenNum[1] || parenNum[2]);
    const expectedNext = activeQuestion.options.length + 1;
    // Accept (1) as start of numeric options, or sequential next option (2), (3), (4), (5)...
    if (num === 1 || (activeQuestion.options.length > 0 && activeQuestion.options[0].labelType === 'number' && num === expectedNext)) {
      return {
        label: String(num),
        labelType: 'number',
        ordinal: num - 1,
        text: (parenNum[3] || '').trim(),
      };
    }
  }

  // Simple numbered options 1) / 1. ONLY when we already have a stem AND either:
  // - we already started numeric options on this question, OR
  // - the question header was explicitly Q-prefixed / "Question:" and num === 1
  const simpleNum = trimmed.match(NUMBER_OPTION_SIMPLE_RE);
  if (simpleNum && activeQuestion !== null && activeQuestion.stemLines.length > 0) {
    const num = Number(simpleNum[1]);
    const alreadyNumeric =
      activeQuestion.options.length > 0 && activeQuestion.options[0].labelType === 'number';
    if (alreadyNumeric && num === activeQuestion.options.length + 1) {
      return {
        label: String(num),
        labelType: 'number',
        ordinal: num - 1,
        text: (simpleNum[2] || '').trim(),
      };
    }
  }

  return null;
}

/**
 * Strictly parses an answer key string without EVER guessing or inventing an answer.
 */
function resolveAnswerKey(
  rawAnswer: string,
  options: RawParsedOption[]
): {
  correctIndex: number | null;
  status: 'ok' | 'missing' | 'invalid' | 'ambiguous';
  reason?: string;
} {
  const cleaned = rawAnswer.trim();
  if (!cleaned) {
    return {
      correctIndex: null,
      status: 'missing',
      reason: 'Missing answer key — select the correct option manually.',
    };
  }

  // Detect explicitly ambiguous answers: "A or B", "A, B", "A & B", "A/B", "Both A and B", "1 and 2", "1/3"
  if (
    /\b(?:both|either|or|and)\b/i.test(cleaned) &&
    /([A-Ha-h]|[1-8]).*([A-Ha-h]|[1-8])/.test(cleaned)
  ) {
    return {
      correctIndex: null,
      status: 'ambiguous',
      reason: `Ambiguous answer key ("${cleaned}") — manual verification required.`,
    };
  }
  if (/^(?:\(?[A-Ha-h]\)?\s*[,/&]\s*\(?[A-Ha-h]\)?|\(?[1-8]\)?\s*[,/&]\s*\(?[1-8]\)?)$/.test(cleaned)) {
    return {
      correctIndex: null,
      status: 'ambiguous',
      reason: `Ambiguous answer key ("${cleaned}") — manual verification required.`,
    };
  }

  const maxValidIndex = Math.min(options.length, 4) - 1;

  // Case 1: Single letter answer: "A", "(a)", "[B]", "C.", "D)", "Option A", "A - Reduce friction", "A) Reduce friction"
  const letterLead = cleaned.match(
    /^(?:option\s+)?(?:\(([a-z])\)|\[([a-z])\]|([a-z]))(?:\s*[.)\-–—:]\s*(.*))?$/i
  );
  if (letterLead) {
    const ch = (letterLead[1] || letterLead[2] || letterLead[3] || '').toUpperCase();
    const trailing = (letterLead[4] || '').trim();
    // Reject if trailing looks like a second answer choice e.g. "A / B"
    if (trailing && /^[/,&]\s*[A-Za-z0-9]/.test(trailing)) {
      return {
        correctIndex: null,
        status: 'ambiguous',
        reason: `Ambiguous answer key ("${cleaned}") — manual verification required.`,
      };
    }
    const idx = letterToIndex(ch);
    if (idx >= 0 && idx <= 3 && idx <= maxValidIndex) {
      return { correctIndex: idx, status: 'ok' };
    }
    return {
      correctIndex: null,
      status: 'invalid',
      reason: `Invalid answer key ("${cleaned}") — option ${ch} is out of valid A–D range.`,
    };
  }

  // Case 2: Numeric answer: "(1)", "[2]", "3", "4)", "Option 1", "(1) Reduce friction"
  const numLead = cleaned.match(
    /^(?:option\s+)?(?:\((\d+)\)|\[(\d+)\]|(\d+))(?:\s*[.)\-–—:]\s*(.*))?$/i
  );
  if (numLead) {
    const num = Number(numLead[1] || numLead[2] || numLead[3]);
    const idx = num - 1;
    if (idx >= 0 && idx <= 3 && idx <= maxValidIndex) {
      return { correctIndex: idx, status: 'ok' };
    }
    return {
      correctIndex: null,
      status: 'invalid',
      reason: `Invalid answer key ("${cleaned}") — option ${num} is out of valid range.`,
    };
  }

  // Case 3: Exact match against option text (e.g. "Answer: Reduce friction")
  const normAns = cleaned.toLowerCase().replace(/[.]+$/, '').trim();
  const matchedIndices: number[] = [];
  options.slice(0, 4).forEach((opt, i) => {
    const normOpt = opt.text.toLowerCase().replace(/[.]+$/, '').trim();
    if (normOpt && normOpt === normAns) {
      matchedIndices.push(i);
    }
  });
  if (matchedIndices.length === 1) {
    return { correctIndex: matchedIndices[0], status: 'ok' };
  }
  if (matchedIndices.length > 1) {
    return {
      correctIndex: null,
      status: 'ambiguous',
      reason: `Ambiguous answer key ("${cleaned}") matches multiple options — verify manually.`,
    };
  }

  return {
    correctIndex: null,
    status: 'invalid',
    reason: `Invalid or unrecognized answer key ("${cleaned}") — select the correct option manually.`,
  };
}

/**
 * Parses a detached Answer Key section into question-number -> answer (+ optional inline explanation).
 */
function parseDetachedAnswerKeySection(lines: string[]): {
  answers: Map<string, string>;
  explanations: Map<string, string>;
} {
  const answers = new Map<string, string>();
  const explanations = new Map<string, string>();

  for (const rawLine of lines) {
    const line = rawLine.trim().replace(/\*\*(.*?)\*\*/g, '$1').trim();
    if (!line || PAGE_MARKER_RE.test(line)) continue;

    // Multi-entry line e.g. "1. A   2. B   3. C   4. D" or "1-A, 2-B, 3-C" or "Q1: (1)  Q2: (3)"
    const pairRe =
      /(?:^|[\s,;]+)(?:q\.?\s*)?(\d{1,4})\s*[.):\-–—]\s*(\(?[A-Ha-h1-8]\)?(?:\s*(?:or|and|[,/&])\s*\(?[A-Ha-h1-8]\)?)?)(?=$|[\s,;]+)/gi;
    const pairs: Array<{ num: string; ans: string }> = [];
    let m: RegExpExecArray | null;
    while ((m = pairRe.exec(line)) !== null) {
      pairs.push({ num: m[1], ans: m[2].trim() });
    }
    if (pairs.length >= 2) {
      for (const p of pairs) {
        answers.set(p.num, p.ans);
      }
      continue;
    }

    // Single entry per line, possibly with explanation: "1. A — Bearings reduce friction" or "Q.2: (3) Explanation..."
    const singleMatch = line.match(
      /^(?:q\.?\s*|question\s*)?(\d{1,4})\s*[.):\-–—]\s*(\(?[A-Za-z0-9]\)?(?:\s*(?:or|and|[,/&])\s*\(?[A-Za-z0-9]\)?)?)(?:\s*[-–—:.]\s*(.+))?$/i
    );
    if (singleMatch) {
      const qNum = singleMatch[1];
      const ansToken = singleMatch[2].trim();
      const extraText = (singleMatch[3] || '').trim();
      answers.set(qNum, ansToken);
      if (extraText.length > 8) {
        explanations.set(qNum, extraText);
      }
    }
  }

  return { answers, explanations };
}

/**
 * Parses a detached Explanations section into question-number -> multi-line explanation text.
 */
function parseDetachedExplanationsSection(lines: string[]): Map<string, string> {
  const map = new Map<string, string>();
  let currentNum: string | null = null;
  let buffer: string[] = [];

  const flush = () => {
    if (currentNum && buffer.length > 0) {
      map.set(currentNum, buffer.join(' ').replace(/\s+/g, ' ').trim());
    }
    buffer = [];
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || PAGE_MARKER_RE.test(line)) continue;
    const startMatch = line.match(
      /^(?:q\.?\s*|question\s*|exp\.?\s*|solution\s*)?(\d{1,4})\s*[.):\-–—]\s*(.*)$/i
    );
    if (startMatch) {
      flush();
      currentNum = startMatch[1];
      const rest = (startMatch[2] || '').trim();
      if (rest) buffer.push(rest);
    } else if (currentNum) {
      buffer.push(line);
    }
  }
  flush();
  return map;
}

export function parseQuestionsFromDocument(params: {
  text: string;
  sourceDocument: string;
  category: LicenseCategory;
  moduleCode: string;
  submodule: string;
}): DocumentParseOutput {
  const { text, sourceDocument, category, moduleCode, submodule } = params;
  const allLines = text.split('\n');
  const warnings: string[] = [];

  // Step 1: Split body from optional detached Answer Key / Explanations sections
  const bodyLines: string[] = [];
  const answerKeyLines: string[] = [];
  const detachedExplanationLines: string[] = [];
  let activeSection: 'body' | 'answer_key' | 'explanations' = 'body';

  for (const rawLine of allLines) {
    const trimmed = rawLine.trim();
    if (ANSWER_KEY_HEADING_RE.test(trimmed)) {
      activeSection = 'answer_key';
      continue;
    }
    if (EXPLANATION_HEADING_RE.test(trimmed)) {
      activeSection = 'explanations';
      continue;
    }
    if (activeSection === 'answer_key') {
      answerKeyLines.push(rawLine);
    } else if (activeSection === 'explanations') {
      detachedExplanationLines.push(rawLine);
    } else {
      bodyLines.push(rawLine);
    }
  }

  const detachedAnswers = parseDetachedAnswerKeySection(answerKeyLines);
  const detachedExplanations = parseDetachedExplanationsSection(detachedExplanationLines);
  // Merge inline explanations found inside a combined Answer Key section
  detachedAnswers.explanations.forEach((val, key) => {
    if (!detachedExplanations.has(key)) {
      detachedExplanations.set(key, val);
    }
  });

  // Step 2: Parse main body into raw question blocks
  const rawQuestions: RawParsedQuestion[] = [];
  const unparsedBlocks: string[] = [];

  let currentPage: number | null = null;
  const parserCtx: {
    current: RawParsedQuestion | null;
    state: 'idle' | 'stem' | 'options' | 'explanation';
  } = {
    current: null,
    state: 'idle',
  };
  let orphanBuffer: string[] = [];
  let sawBlankAfterOptions = false;

  const flushOrphan = () => {
    const joined = orphanBuffer.join(' ').trim();
    if (joined.length >= 20) {
      unparsedBlocks.push(joined);
    }
    orphanBuffer = [];
  };

  const flushCurrent = () => {
    const active = parserCtx.current;
    if (!active) return;
    const hasStem = active.stemLines.join(' ').trim().length > 0;
    const hasOptions = active.options.length > 0;
    if (hasStem && hasOptions) {
      rawQuestions.push(active);
    } else if (!hasStem && hasOptions) {
      // Explicitly keep items with missing stem so validation rejects them visibly!
      rawQuestions.push(active);
    } else if (hasStem && !hasOptions) {
      // Could be a document title/header or an unparsed paragraph
      const textBlock = active.stemLines.join(' ').trim();
      if (textBlock.length >= 25) {
        unparsedBlocks.push(textBlock);
      }
    }
    parserCtx.current = null;
    parserCtx.state = 'idle';
    sawBlankAfterOptions = false;
  };

  const startNewQuestion = (qNum: string, initialStem: string) => {
    flushCurrent();
    flushOrphan();
    parserCtx.current = {
      questionNumber: qNum,
      stemLines: initialStem ? [initialStem] : [],
      options: [],
      rawAnswerText: '',
      explanationLines: [],
      sourcePage: currentPage,
    };
    parserCtx.state = 'stem';
    sawBlankAfterOptions = false;
  };

  for (let i = 0; i < bodyLines.length; i += 1) {
    const rawLine = bodyLines[i];
    const line = rawLine.trim();

    // Track PDF page markers
    const pageMatch = line.match(PAGE_MARKER_RE);
    if (pageMatch) {
      currentPage = Number(pageMatch[1]);
      continue;
    }

    // Blank line tracking
    if (!line) {
      if (parserCtx.current && parserCtx.current.options.length >= 2) {
        sawBlankAfterOptions = true;
      }
      if (!parserCtx.current && orphanBuffer.length > 0) {
        flushOrphan();
      }
      continue;
    }

    // Check inline Answer line
    const ansMatch = line.match(INLINE_ANSWER_RE);
    if (ansMatch && parserCtx.current) {
      // Handle answer + inline explanation on same line: "Answer: A | Explanation: ..."
      const rawVal = ansMatch[1].trim();
      const splitExpl = rawVal.match(/^(.+?)\s+(?:explanation|rationale|reason)\s*[:\-]\s*(.+)$/i);
      if (splitExpl) {
        parserCtx.current.rawAnswerText = splitExpl[1].trim();
        parserCtx.current.explanationLines.push(splitExpl[2].trim());
        parserCtx.state = 'explanation';
      } else {
        parserCtx.current.rawAnswerText = rawVal;
      }
      sawBlankAfterOptions = true;
      continue;
    }

    // Check inline Explanation line
    const explMatch = line.match(INLINE_EXPLANATION_RE);
    if (explMatch && parserCtx.current) {
      const rest = explMatch[1].trim();
      if (rest) parserCtx.current.explanationLines.push(rest);
      parserCtx.state = 'explanation';
      sawBlankAfterOptions = false;
      continue;
    }

    // Check inline same-line multiple options (e.g., "A) One  B) Two  C) Three  D) Four")
    const inlineOpts = trySplitInlineOptions(
      line,
      parserCtx.current !== null && parserCtx.current.stemLines.length > 0
    );
    if (inlineOpts && inlineOpts.length >= 2) {
      if (!parserCtx.current) {
        // Promote buffered orphan line as unnumbered question stem if present
        const promotedStem = orphanBuffer.join(' ').trim();
        orphanBuffer = [];
        startNewQuestion('', promotedStem);
      }
      if (parserCtx.current) {
        parserCtx.current.options.push(...inlineOpts);
        parserCtx.state = 'options';
        sawBlankAfterOptions = false;
      }
      continue;
    }

    // Check single option line BEFORE numeric question check so "(1) Option" isn't confused with question "(1)"
    const singleOpt = tryMatchSingleOption(line, parserCtx.current);
    if (singleOpt) {
      if (!parserCtx.current) {
        const promotedStem = orphanBuffer.join(' ').trim();
        orphanBuffer = [];
        startNewQuestion('', promotedStem);
      }
      if (parserCtx.current) {
        parserCtx.current.options.push(singleOpt);
        parserCtx.state = 'options';
        sawBlankAfterOptions = false;
      }
      continue;
    }

    // Check explicit "Question:" / "Question 1:" / "Q.1" / "Q1." / "Q:"
    const explicitQ = line.match(EXPLICIT_Q_WORD_RE);
    if (explicitQ) {
      const qNum = explicitQ[1] || explicitQ[2] || '';
      const rest = (explicitQ[3] || '').trim();
      startNewQuestion(qNum, rest);
      continue;
    }

    // Check numeric question header "1. What is..." / "1) What is..." / "(1) What is..."
    const numericQ = line.match(NUMERIC_Q_RE);
    if (numericQ) {
      const qNum = numericQ[1] || numericQ[2] || '';
      const rest = (numericQ[3] || '').trim();
      // Only treat as a new question if we are NOT in the middle of reading options of the same question OR if we already have >=2 options (or stem is empty)
      const looksLikeNewQuestion =
        !parserCtx.current ||
        parserCtx.current.options.length >= 2 ||
        parserCtx.current.rawAnswerText.length > 0 ||
        parserCtx.state === 'explanation' ||
        sawBlankAfterOptions;

      if (looksLikeNewQuestion) {
        startNewQuestion(qNum, rest);
        continue;
      }
    }

    // Unnumbered question transition: if we already finished a previous question (has >=2 options AND either has an answer/explanation OR we saw a blank line after options), look ahead to see if upcoming lines contain options!
    if (
      parserCtx.current &&
      parserCtx.current.options.length >= 2 &&
      (parserCtx.current.rawAnswerText.length > 0 || sawBlankAfterOptions)
    ) {
      // Look ahead up to 4 non-empty lines to see if options follow this line
      let optionsAhead = false;
      let checked = 0;
      for (let j = i + 1; j < bodyLines.length && checked < 4; j += 1) {
        const nextTrim = bodyLines[j].trim();
        if (!nextTrim || PAGE_MARKER_RE.test(nextTrim)) continue;
        checked += 1;
        if (
          LETTER_OPTION_RE.test(nextTrim) ||
          NUMBER_OPTION_PARENS_RE.test(nextTrim) ||
          trySplitInlineOptions(nextTrim, true) !== null
        ) {
          optionsAhead = true;
          break;
        }
        if (EXPLICIT_Q_WORD_RE.test(nextTrim)) break;
      }

      if (optionsAhead) {
        startNewQuestion('', line);
        continue;
      }
    }

    // Continuation lines inside active question
    if (parserCtx.current) {
      if (parserCtx.state === 'explanation') {
        parserCtx.current.explanationLines.push(line);
      } else if (
        parserCtx.state === 'options' &&
        parserCtx.current.options.length > 0 &&
        !sawBlankAfterOptions
      ) {
        const lastOpt = parserCtx.current.options[parserCtx.current.options.length - 1];
        lastOpt.text = `${lastOpt.text} ${line}`.trim();
      } else if (parserCtx.state === 'stem') {
        parserCtx.current.stemLines.push(line);
      } else {
        // After options + blank line without options ahead -> orphan or trailing text
        orphanBuffer.push(line);
      }
    } else {
      // No active question yet: buffer line in case options immediately follow (unnumbered first question)
      orphanBuffer.push(line);
    }
  }

  flushCurrent();
  flushOrphan();

  // Step 3: Attach detached Answer Key & Detached Explanations and build validated ExtractedImportQuestion objects
  const questions: ExtractedImportQuestion[] = rawQuestions.map((rq, idx) => {
    const seqNum = rq.questionNumber || String(idx + 1);
    const stem = rq.stemLines.join(' ').replace(/\s+/g, ' ').trim();

    // Preserve first 4 options + capture any >4 options without silently dropping!
    const primaryOptions = rq.options.slice(0, 4).map((o) => o.text.replace(/\s+/g, ' ').trim());
    const extraOptions = rq.options.slice(4).map((o) => `${o.label}) ${o.text.replace(/\s+/g, ' ').trim()}`);

    // Pad editable UI slots to 4 only visually in UI; keep parsed options accurate while ensuring A-D slots exist
    const normalizedOptions = [...primaryOptions];
    while (normalizedOptions.length < 4) {
      normalizedOptions.push('');
    }

    // Resolve answer: inline first, then detached answer key by questionNumber or sequential index
    let rawAnswer = rq.rawAnswerText.trim();
    if (!rawAnswer) {
      rawAnswer =
        detachedAnswers.answers.get(rq.questionNumber) ||
        detachedAnswers.answers.get(seqNum) ||
        '';
    }

    // Resolve explanation: inline first, then detached explanation section
    let explanation = rq.explanationLines.join(' ').replace(/\s+/g, ' ').trim();
    if (!explanation) {
      explanation =
        detachedExplanations.get(rq.questionNumber) ||
        detachedExplanations.get(seqNum) ||
        '';
    }

    const answerCheck = resolveAnswerKey(rawAnswer, rq.options);
    const validationErrors: string[] = [];
    const validationWarnings: string[] = [];
    let validationStatus: ImportValidationStatus = 'valid';

    // Rule 1: Missing question statement -> Reject
    if (stem.length < 3) {
      validationErrors.push('Missing question statement.');
      validationStatus = 'rejected';
    }

    // Rule 2: Missing options -> Flag for correction
    const filledOptionsCount = primaryOptions.filter((o) => o.trim().length > 0).length;
    if (filledOptionsCount < 2) {
      validationErrors.push(`Missing options: only ${filledOptionsCount} option(s) found.`);
      if (validationStatus !== 'rejected') validationStatus = 'warning';
    } else if (filledOptionsCount < 4) {
      validationWarnings.push(
        `Missing options: ${filledOptionsCount} of 4 options detected — review or fill missing options.`
      );
      if (validationStatus === 'valid') validationStatus = 'warning';
    }

    // Rule 3: More than 4 options -> Flag for manual review (do NOT silently discard)
    if (extraOptions.length > 0) {
      validationWarnings.push(
        `More than 4 options detected (${rq.options.length} total). Extra option(s) preserved for manual review.`
      );
      if (validationStatus === 'valid') validationStatus = 'warning';
    }

    // Rule 4: Missing / Invalid / Ambiguous answer key (NEVER guess!)
    if (answerCheck.status === 'missing') {
      validationErrors.push(answerCheck.reason || 'Missing answer key.');
      if (validationStatus !== 'rejected') validationStatus = 'incomplete';
    } else if (answerCheck.status === 'invalid') {
      validationErrors.push(answerCheck.reason || 'Invalid answer key.');
      if (validationStatus !== 'rejected') validationStatus = 'warning';
    } else if (answerCheck.status === 'ambiguous') {
      validationErrors.push(answerCheck.reason || 'Ambiguous answer key.');
      if (validationStatus !== 'rejected') validationStatus = 'warning';
    }

    // Rule 5: Missing explanation is explicitly allowed (no error/warning blocking import)

    const contentHash = computeStemContentHash(stem || `empty_${idx}_${sourceDocument}`);

    return {
      tempId: `imp_${Date.now().toString(36)}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
      questionNumber: rq.questionNumber || String(idx + 1),
      stem,
      options: normalizedOptions,
      extraOptions,
      correctIndex: answerCheck.correctIndex,
      rawAnswerText: rawAnswer,
      explanation,
      sourceDocument,
      sourcePage: rq.sourcePage,
      category,
      moduleCode,
      submodule,
      validationStatus,
      validationErrors,
      validationWarnings,
      duplicateKind: 'none',
      duplicateAction: 'skip',
      reviewDecision: validationStatus === 'rejected' ? 'rejected' : 'pending',
      contentHash,
    };
  });

  if (questions.length === 0 && text.trim().length > 0) {
    warnings.push(
      'No structured MCQs could be automatically recognized from this document. Check that options use A)/B)/C)/D), A./B./C./D., or (1)/(2)/(3)/(4) formatting.'
    );
  }
  if (unparsedBlocks.length > 0) {
    warnings.push(
      `${unparsedBlocks.length} unrecognized text block(s) were preserved in the report rather than silently discarded.`
    );
  }

  return {
    questions,
    unparsedBlocksCount: unparsedBlocks.length,
    unparsedSample: unparsedBlocks.slice(0, 2).join('\n---\n').slice(0, 420),
    warnings,
  };
}
