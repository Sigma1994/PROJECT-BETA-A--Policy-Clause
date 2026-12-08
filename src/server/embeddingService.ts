import crypto from 'crypto';
import { GoogleGenAI } from '@google/genai';
import { getCachedJson, setCachedJson } from './cacheStore.js';
import {
  computeConceptVector,
  getIdf,
  tokenizeLexical,
} from './hybridEngine.js';

export type EmbeddingSource = 'GEMINI_EMBEDDING_2' | 'DETERMINISTIC_HYBRID';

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

function l2NormalizeToDim(values: number[], dim: number): number[] {
  const out = new Array<number>(dim).fill(0);
  const copyLen = Math.min(values.length, dim);
  let norm = 0;
  for (let i = 0; i < copyLen; i++) {
    out[i] = Number(values[i] || 0);
    norm += out[i] * out[i];
  }
  norm = Math.sqrt(norm);
  if (norm > 0) {
    for (let i = 0; i < dim; i++) {
      out[i] = Number((out[i] / norm).toFixed(6));
    }
  } else {
    out[0] = 1;
  }
  return out;
}

export function buildDeterministicDenseVector(text: string, dim = 128): number[] {
  const safeDim = Math.max(16, Math.min(4096, Math.floor(dim)));
  const vec = new Array<number>(safeDim).fill(0);
  const concept = computeConceptVector(text);
  const conceptSlots = Math.min(16, concept.length, safeDim);
  for (let i = 0; i < conceptSlots; i++) {
    vec[i] = concept[i];
  }

  const hashSlots = Math.max(1, safeDim - conceptSlots);
  const tokens = tokenizeLexical(text);
  for (const tok of tokens) {
    const hash = crypto.createHash('md5').update(tok).digest();
    const bucket1 = conceptSlots + (hash.readUInt16BE(0) % hashSlots);
    const sign1 = (hash[2] & 1) === 0 ? 1 : -1;
    const weight = Math.max(0.6, Math.min(3.0, getIdf(tok)));
    vec[bucket1] += sign1 * weight;

    if (safeDim >= 128) {
      const bucket2 = conceptSlots + (hash.readUInt16BE(4) % hashSlots);
      const sign2 = (hash[6] & 1) === 0 ? 1 : -1;
      vec[bucket2] += sign2 * weight * 0.5;
    }
  }

  return l2NormalizeToDim(vec, safeDim);
}

export async function embedTextsNeural(
  texts: string[],
  dim: number
): Promise<{ vectors: number[][]; source: EmbeddingSource }> {
  if (texts.length === 0) {
    return { vectors: [], source: 'GEMINI_EMBEDDING_2' };
  }

  const ai = getGeminiClient();
  if (!ai) {
    return {
      vectors: texts.map((t) => buildDeterministicDenseVector(t, dim)),
      source: 'DETERMINISTIC_HYBRID',
    };
  }

  // Check cache per text first
  const cachedResults: Array<number[] | null> = await Promise.all(
    texts.map(async (txt) => {
      const hash = crypto.createHash('sha256').update(`${dim}:${txt}`).digest('hex');
      return getCachedJson<number[]>(`emb:v2:${hash}`);
    })
  );

  const missingIndices: number[] = [];
  const missingTexts: string[] = [];
  cachedResults.forEach((vec, idx) => {
    if (!vec || vec.length !== dim) {
      missingIndices.push(idx);
      missingTexts.push(texts[idx]);
    }
  });

  if (missingTexts.length === 0) {
    return {
      vectors: cachedResults as number[][],
      source: 'GEMINI_EMBEDDING_2',
    };
  }

  try {
    const BATCH_SIZE = 32;
    const generated: number[][] = [];
    for (let i = 0; i < missingTexts.length; i += BATCH_SIZE) {
      const batch = missingTexts.slice(i, i + BATCH_SIZE);
      const resp = await ai.models.embedContent({
        model: 'gemini-embedding-2',
        contents: batch,
        config: {
          outputDimensionality: dim,
        },
      });
      const embeddings = resp.embeddings ?? [];
      if (embeddings.length !== batch.length) {
        throw new Error('Embedding count mismatch from gemini-embedding-2');
      }
      for (const emb of embeddings) {
        generated.push(l2NormalizeToDim(emb.values ?? [], dim));
      }
    }

    for (let j = 0; j < missingIndices.length; j++) {
      const origIdx = missingIndices[j];
      const vec = generated[j];
      cachedResults[origIdx] = vec;
      const hash = crypto
        .createHash('sha256')
        .update(`${dim}:${texts[origIdx]}`)
        .digest('hex');
      void setCachedJson(`emb:v2:${hash}`, vec, 900);
    }

    return {
      vectors: cachedResults as number[][],
      source: 'GEMINI_EMBEDDING_2',
    };
  } catch (err) {
    console.warn('gemini-embedding-2 unavailable, using deterministic hybrid fallback:', err);
    return {
      vectors: texts.map((t, idx) => cachedResults[idx] ?? buildDeterministicDenseVector(t, dim)),
      source: 'DETERMINISTIC_HYBRID',
    };
  }
}
