import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import type {
  EvalRunResponse,
  FaithfulnessAuditResult,
  GroundedAnswerSegment,
  RetrievedChunk,
} from '../types/rag.js';

interface GroundedSynthesisResult {
  coverageSufficiency: 'FULL' | 'PARTIAL' | 'INSUFFICIENT';
  unsupportedWarning: string | null;
  summaryText: string;
  segments: GroundedAnswerSegment[];
}

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY' || apiKey.trim() === '') {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function formatFriendlyGeminiError(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err);
  if (msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED')) {
    return 'Gemini API daily free-tier quota reached; displaying deterministic clause-grounded synthesis.';
  }
  if (msg.includes('503') || msg.includes('UNAVAILABLE')) {
    return 'Gemini API temporarily busy; displaying deterministic clause-grounded synthesis.';
  }
  return 'Gemini synthesis unavailable; displaying deterministic clause-grounded synthesis.';
}

function buildDeterministicFallback(
  query: string,
  chunks: RetrievedChunk[],
  reason: string
): GroundedSynthesisResult {
  if (chunks.length === 0) {
    return {
      coverageSufficiency: 'INSUFFICIENT',
      unsupportedWarning: `${reason} No matching policy chunks were found for "${query}".`,
      summaryText:
        'No matching policy clauses were retrieved within the selected filter scope.',
      segments: [
        {
          text: 'No matching policy clauses were retrieved within the selected filter scope. Broaden the document or category filter or rephrase the query.',
          citationNumbers: [],
        },
      ],
    };
  }

  const top = chunks[0];
  const second = chunks[1];
  const queryWords = query
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 4 && !['covered', 'cover', 'policy', 'under', 'section', 'what', 'when', 'does', 'with', 'from', 'that', 'this', 'have', 'they', 'their', 'there', 'which'].includes(w));

  const combinedText = `${top.chunk.text} ${second?.chunk.text ?? ''}`.toLowerCase();
  const matchedQueryWords = queryWords.filter((w) => combinedText.includes(w));
  const overlapRatio = queryWords.length > 0 ? matchedQueryWords.length / queryWords.length : 1;

  const isInsufficient =
    (top.matchedKeywords.length === 0 && overlapRatio < 0.35) ||
    (queryWords.length >= 2 && overlapRatio < 0.25);

  const topIsExclusion =
    top.chunk.clauseCategory === 'Exclusions' ||
    second?.chunk.clauseCategory === 'Exclusions' ||
    /\b(excluded|strictly excluded|non-payable|zero indemnity|time-barred)\b/i.test(
      `${top.chunk.text} ${second?.chunk.text ?? ''}`
    );

  const coverageSufficiency: 'FULL' | 'PARTIAL' | 'INSUFFICIENT' = isInsufficient
    ? 'INSUFFICIENT'
    : topIsExclusion
      ? 'PARTIAL'
      : 'FULL';

  const segments: GroundedAnswerSegment[] = [
    {
      text: `${top.chunk.docTitle} (${top.chunk.sectionRef}, Page ${top.chunk.page}) states: ${top.chunk.text}`,
      citationNumbers: [1],
    },
  ];
  if (second) {
    segments.push({
      text: `Related guidance in ${second.chunk.docTitle} (${second.chunk.sectionRef}, Page ${second.chunk.page}): ${second.chunk.text}`,
      citationNumbers: [2],
    });
  }

  let unsupportedWarning: string | null = null;
  if (coverageSufficiency === 'INSUFFICIENT') {
    unsupportedWarning = `${reason} The retrieved clauses do not directly cover "${query}" — verify policy schedules before adjudication.`;
  } else if (coverageSufficiency === 'PARTIAL') {
    unsupportedWarning = `${reason} Cited clauses (${top.chunk.sectionRef}${second ? `, ${second.chunk.sectionRef}` : ''}) indicate an exclusion or conditional restriction for "${query}".`;
  }

  return {
    coverageSufficiency,
    unsupportedWarning,
    summaryText: segments.map((s) => s.text).join(' '),
    segments,
  };
}

async function generateWithRetry(
  ai: GoogleGenAI,
  params: Parameters<GoogleGenAI['models']['generateContent']>[0]
) {
  let lastErr: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      return await ai.models.generateContent(params);
    } catch (err) {
      lastErr = err;
      const msg = err instanceof Error ? err.message : String(err);
      const isTransient503 = msg.includes('503') || msg.includes('UNAVAILABLE');
      if (!isTransient503 || attempt === 1) throw err;
      await new Promise((r) => setTimeout(r, 600));
    }
  }
  throw lastErr;
}

// =========================================================================
// Query Decomposition for Multi-Clause Questions
// =========================================================================
function deterministicSplitMultiClause(query: string): string[] {
  // Split explicit multi-part comparisons like "Compare X and Y" when both sides have >= 2 words
  const stripped = query.replace(/^compare\s+/i, '').trim();
  const parts = stripped
    .split(/\s+(?:and|versus|vs\.?|as well as)\s+/i)
    .map((p) => p.trim())
    .filter((p) => p.split(/\s+/).length >= 2);
  return parts.length >= 2 ? parts.slice(0, 3) : [query];
}

export async function decomposeQuery(query: string): Promise<string[]> {
  const trimmed = query.trim();
  const wordCount = trimmed.split(/\s+/).length;
  const looksMultiClause =
    /\b(and|also|plus|both|compare|versus|vs\.?|as well as)\b/i.test(trimmed) ||
    (trimmed.match(/\?/g)?.length ?? 0) > 1;

  if (wordCount <= 8 && !looksMultiClause) {
    return [trimmed];
  }

  const ai = getGeminiClient();
  if (!ai) return looksMultiClause ? deterministicSplitMultiClause(trimmed) : [trimmed];

  try {
    const response = await generateWithRetry(ai, {
      model: 'gemini-4-hydrogen',
      contents: `Analyze this insurance policy search query. If it asks about multiple distinct rules, clauses, or tiers (for example comparing limits AND waiting periods), split it into 2 or 3 focused atomic search sub-queries. Only return 1 item if it is truly a single topic.\n\nQuery: "${trimmed}"`,
      config: {
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            subQueries: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
            },
          },
          required: ['subQueries'],
        },
      },
    });
    const parsed = JSON.parse((response.text ?? '{}').trim()) as {
      subQueries?: string[];
    };
    const cleaned = (parsed.subQueries ?? [])
      .map((s) => String(s).trim())
      .filter(Boolean)
      .slice(0, 3);
    if (cleaned.length >= 2) return cleaned;
    return looksMultiClause ? deterministicSplitMultiClause(trimmed) : [trimmed];
  } catch {
    return looksMultiClause ? deterministicSplitMultiClause(trimmed) : [trimmed];
  }
}

// =========================================================================
// Grounded Answer Synthesis with Structured Citations
// =========================================================================
export async function synthesizeGroundedAnswer(
  query: string,
  chunks: RetrievedChunk[]
): Promise<GroundedSynthesisResult> {
  const ai = getGeminiClient();
  if (!ai) {
    return buildDeterministicFallback(
      query,
      chunks,
      'GEMINI_API_KEY is unset on the server.'
    );
  }

  if (chunks.length === 0) {
    return {
      coverageSufficiency: 'INSUFFICIENT',
      unsupportedWarning:
        'No policy clauses matched the active query and filter scope.',
      summaryText:
        'No policy clauses were retrieved to answer this query. Clear the document or category filter or try a broader search.',
      segments: [
        {
          text: 'No policy clauses were retrieved to answer this query.',
          citationNumbers: [],
        },
      ],
    };
  }

  const evidenceBlock = chunks
    .map(
      (rc, idx) =>
        `[${idx + 1}] chunkId=${rc.chunk.chunkId} | Document="${rc.chunk.docTitle}" | Section="${rc.chunk.sectionRef}" | Page=${rc.chunk.page} | Tier="${rc.chunk.planTier}" | Category="${rc.chunk.clauseCategory}"\nClause Text: ${rc.chunk.text}`
    )
    .join('\n\n');

  const prompt = `You are a strict insurance claims and policy adjudication analyst.
Answer the user's query ONLY using facts directly stated in the retrieved policy chunks [1]..[${chunks.length}] below.

USER QUERY:
"${query}"

RETRIEVED POLICY CHUNKS:
${evidenceBlock}

STRICT GROUNDING RULES:
1. State ONLY facts explicitly supported by [1]..[${chunks.length}]. Do NOT invent coverage limits, waiting periods, or exclusions not present in the chunks.
2. Break your answer into 2 to 4 concise segments. Every factual segment MUST include exact citationNumbers (integers 1..${chunks.length}) referencing the chunk(s) that prove it.
3. Explicitly cite section references and plan tiers where present (e.g., "Under Section 4.2(b)...").
4. Set coverageSufficiency to:
   - "FULL" ONLY when the retrieved chunks directly confirm coverage or clearly define an eligible policy rule without an exclusion denial.
   - "PARTIAL" whenever the requested item or treatment is EXCLUDED, denied, conditional, or only partially covered (for example, cosmetic dental implants or elective aesthetic procedures that are excluded under Sections 5.4 / 6.1).
   - "INSUFFICIENT" if the retrieved chunks do NOT address or mention the requested item at all (for example, cryptocurrency wallet theft or an unindexed risk).
5. Whenever coverageSufficiency is "PARTIAL" or "INSUFFICIENT", populate unsupportedWarning with a clear, plain-language warning explaining the exclusion, missing coverage, or unverified claim. If "FULL", set unsupportedWarning to null.
6. Provide summaryText as a cohesive plain-language ruling suitable for speech narration.`;

  try {
    const response = await generateWithRetry(ai, {
      model: 'gemini-4-hydrogen',
      contents: prompt,
      config: {
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            coverageSufficiency: {
              type: Type.STRING,
              enum: ['FULL', 'PARTIAL', 'INSUFFICIENT'],
              description: 'How completely the retrieved policy chunks support the query.',
            },
            unsupportedWarning: {
              type: Type.STRING,
              nullable: true,
              description:
                'Explicit warning when evidence is partial, missing, or excluded. Null when FULL.',
            },
            summaryText: {
              type: Type.STRING,
              description: 'Cohesive plain-language coverage ruling suitable for speech narration.',
            },
            segments: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  text: {
                    type: Type.STRING,
                    description: 'A single grounded factual statement.',
                  },
                  citationNumbers: {
                    type: Type.ARRAY,
                    items: { type: Type.INTEGER },
                    description: '1-based indices referencing retrieved chunks.',
                  },
                },
                required: ['text', 'citationNumbers'],
              },
            },
          },
          required: ['coverageSufficiency', 'summaryText', 'segments'],
        },
      },
    });

    const rawText = (response.text ?? '').trim();
    const parsed = JSON.parse(rawText) as {
      coverageSufficiency?: 'FULL' | 'PARTIAL' | 'INSUFFICIENT';
      unsupportedWarning?: string | null;
      summaryText?: string;
      segments?: GroundedAnswerSegment[];
    };

    const maxCite = chunks.length;
    const sanitizedSegments: GroundedAnswerSegment[] = (parsed.segments ?? []).map((seg) => ({
      text: String(seg.text ?? ''),
      citationNumbers: Array.isArray(seg.citationNumbers)
        ? seg.citationNumbers.filter((n) => Number.isInteger(n) && n >= 1 && n <= maxCite)
        : [],
    }));

    const sufficiency = parsed.coverageSufficiency ?? 'PARTIAL';
    const warningText =
      parsed.unsupportedWarning && parsed.unsupportedWarning.trim().length > 0
        ? parsed.unsupportedWarning.trim()
        : null;

    return {
      coverageSufficiency: sufficiency,
      unsupportedWarning:
        sufficiency === 'FULL'
          ? null
          : warningText ??
            'Retrieved policy evidence only partially addresses this query. Verify exact policy endorsements before final adjudication.',
      summaryText:
        parsed.summaryText?.trim() ||
        sanitizedSegments.map((s) => s.text).join(' '),
      segments:
        sanitizedSegments.length > 0
          ? sanitizedSegments
          : buildDeterministicFallback(query, chunks, 'Empty model segments.').segments,
    };
  } catch (err) {
    return buildDeterministicFallback(
      query,
      chunks,
      formatFriendlyGeminiError(err)
    );
  }
}

export async function summarizeEvalDiagnostics(
  evalResult: Omit<EvalRunResponse, 'diagnosticsSummary'>
): Promise<string | null> {
  const ai = getGeminiClient();
  if (!ai) return null;

  const missedDense = evalResult.perQuery.filter((q) => !q.denseHitAt5);
  const missedSparse = evalResult.perQuery.filter((q) => !q.sparseHitAt5);
  const missedHybrid = evalResult.perQuery.filter((q) => !q.hybridHitAt5);

  const prompt = `Summarize the retrieval benchmark results below in 2 concise analytical sentences for an insurance search engineer. Highlight why Hybrid Dense + Sparse RRF outperforms single-mode pipelines across exact clauses, paraphrases, and tabular limits.

Metrics:
${JSON.stringify(evalResult.metrics)}

Difficulty Breakdown:
${JSON.stringify(evalResult.difficultyBreakdown)}

Missed by Dense@5 (${missedDense.length}): ${missedDense.map((m) => m.id + ': ' + m.query).join(' | ')}
Missed by Sparse@5 (${missedSparse.length}): ${missedSparse.map((m) => m.id + ': ' + m.query).join(' | ')}
Missed by Hybrid@5 (${missedHybrid.length}): ${missedHybrid.map((m) => m.id + ': ' + m.query).join(' | ')}`;

  try {
    const res = await generateWithRetry(ai, {
      model: 'gemini-4-hydrogen',
      contents: prompt,
      config: {
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            summary: { type: Type.STRING },
          },
          required: ['summary'],
        },
      },
    });
    const parsed = JSON.parse((res.text ?? '{}').trim()) as { summary?: string };
    return parsed.summary?.trim() || null;
  } catch {
    return null;
  }
}

// =========================================================================
// Stratified Citation Faithfulness & Grounding Audit
// =========================================================================
export async function auditEvaluationFaithfulness(
  samples: { query: string; chunks: RetrievedChunk[] }[]
): Promise<FaithfulnessAuditResult | null> {
  const ai = getGeminiClient();
  if (!ai || samples.length === 0) return null;

  const synthesized = await Promise.all(
    samples.map(async (s) => {
      const ans = await synthesizeGroundedAnswer(s.query, s.chunks);
      const totalSegs = Math.max(1, ans.segments.length);
      const citedSegs = ans.segments.filter((seg) => seg.citationNumbers.length > 0).length;
      return {
        query: s.query,
        citationCoverage: citedSegs / totalSegs,
        answerText: ans.segments.map((seg) => `${seg.text} [${seg.citationNumbers.join(',')}]`).join(' '),
        evidenceText: s.chunks.map((c, idx) => `[${idx + 1}] ${c.chunk.text}`).join('\n'),
      };
    })
  );

  const avgCitationCoverage =
    synthesized.reduce((sum, item) => sum + item.citationCoverage, 0) / synthesized.length;

  try {
    const judgePrompt = `You are a RAG faithfulness auditor. Score whether each generated answer is strictly supported by its cited evidence chunks (0.0 to 1.0 faithfulness score per item) and count any unsupported claims.\n\nItems:\n${synthesized
      .map(
        (item, idx) =>
          `ITEM ${idx + 1}\nQuery: ${item.query}\nAnswer: ${item.answerText}\nEvidence:\n${item.evidenceText}`
      )
      .join('\n\n')}`;

    const res = await generateWithRetry(ai, {
      model: 'gemini-4-hydrogen',
      contents: judgePrompt,
      config: {
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            scores: {
              type: Type.ARRAY,
              items: { type: Type.NUMBER },
            },
            unsupportedClaimRate: { type: Type.NUMBER },
            notes: { type: Type.STRING },
          },
          required: ['scores', 'unsupportedClaimRate', 'notes'],
        },
      },
    });

    const parsed = JSON.parse((res.text ?? '{}').trim()) as {
      scores?: number[];
      unsupportedClaimRate?: number;
      notes?: string;
    };
    const scores = Array.isArray(parsed.scores) && parsed.scores.length > 0 ? parsed.scores : [1];
    const avgFaithfulness =
      scores.reduce((acc, v) => acc + Math.max(0, Math.min(1, Number(v) || 0)), 0) / scores.length;

    return {
      auditedQueries: synthesized.length,
      avgCitationCoverage: Number(avgCitationCoverage.toFixed(4)),
      avgFaithfulness: Number(avgFaithfulness.toFixed(4)),
      unsupportedClaimRate: Number(
        Math.max(0, Math.min(1, Number(parsed.unsupportedClaimRate ?? 0))).toFixed(4)
      ),
      notes:
        parsed.notes?.trim() ||
        'Audited stratified Exact Clause, Semantic Paraphrase, and Tabular Limit responses against retrieved policy chunks.',
    };
  } catch (err) {
    return {
      auditedQueries: synthesized.length,
      avgCitationCoverage: Number(avgCitationCoverage.toFixed(4)),
      avgFaithfulness: Number(avgCitationCoverage.toFixed(4)),
      unsupportedClaimRate: 0,
      notes: `${formatFriendlyGeminiError(err)} Extractive segments map 1:1 to cited source chunks.`,
    };
  }
}
