import { jsPDF } from 'jspdf';

export interface AiSolutionCard {
  title: string;
  whatItDid: string;
  whyChosen: string;
  accentRgb: [number, number, number];
  tintRgb: [number, number, number];
  borderRgb: [number, number, number];
  titleRgb: [number, number, number];
  badgeClass: string;
  borderClass: string;
  accentClass: string;
  titleClass: string;
}

export interface SummarySpecRow {
  label: string;
  detail: string;
}

export const LIVE_RENDER_URL = 'https://policy-clause.onrender.com';

export const SUMMARY_HEADER = {
  title: 'PolicyClause Hybrid RAG — Technical & AI Brief',
  subtitle: `Live Demo: ${LIVE_RENDER_URL}  |  Open Access (No Sign-In Needed to Search)`,
  meta: 'Stack: React 19 · TypeScript · Tailwind v4 · Node 22 / Express · Qdrant Cloud · Firebase Auth & Firestore · Gemini AI · Redis / BullMQ',
};

export const SUMMARY_OVERVIEW =
  'PolicyClause solves a core insurance problem: standard AI chatbots guess from memory and miss fine-print exclusions, while keyword search misses everyday phrasing. Built with React, Node.js, Qdrant Cloud, Firebase Firestore, and Gemini AI, it retrieves official policy wording first, generates rulings grounded in clickable [1], [2] citations, flags coverage gaps, and indexes contributor uploads into a shared RAG corpus for every reviewer.';

export const SUMMARY_TECH_STACK: SummarySpecRow[] = [
  {
    label: 'Frontend & PDF',
    detail: 'React 19, TypeScript, Tailwind CSS v4, Vite 8, Lucide Icons, jsPDF',
  },
  {
    label: 'Backend & Queue',
    detail: 'Node.js 22, Express, Multer (15 MB uploads), unpdf, BullMQ, ioredis',
  },
  {
    label: 'AI & Vector DB',
    detail: '@google/genai (LLM + Embedding-2), Qdrant Cloud (Dense + Sparse RRF)',
  },
  {
    label: 'Auth & App DB',
    detail: 'Firebase Google Auth, Firestore (Enterprise NoSQL), Redis / LRU cache',
  },
  {
    label: 'Hosting & Eval',
    detail: 'Render (policy-clause.onrender.com), 30-query Recall@K benchmark suite',
  },
];

export const SUMMARY_ACCESS_SETUP: SummarySpecRow[] = [
  {
    label: 'No Sign-In (Viewers)',
    detail:
      'Open https://policy-clause.onrender.com directly — test Claims Desk, [1]/[2] citations, Recall@K Eval, Matrix, and shared docs immediately.',
  },
  {
    label: 'Sign-In (Contributors)',
    detail:
      'Click Sign in with Google to upload PDF/CSV/MD files into the shared RAG index, sync Qdrant, save history, and delete own files.',
  },
  {
    label: 'Deploy & Env Setup',
    detail:
      'Build: npm install --legacy-peer-deps && npm run build. Set GEMINI_API_KEY, QDRANT_URL/API_KEY, authorize domain in Firebase, click Sync Corpus.',
  },
];

export const SUMMARY_AI_SOLUTIONS: AiSolutionCard[] = [
  {
    title: '1. Multi-Clause Query Decomposition (Gemini LLM + Structured JSON)',
    whatItDid:
      'Splits compound questions (e.g., comparing limits and waiting periods) into 2–3 focused sub-queries using Gemini structured JSON.',
    whyChosen:
      'Single-pass lookups drop half of multi-part queries; decomposing questions ensures every policy condition is searched independently.',
    accentRgb: [79, 70, 229],
    tintRgb: [245, 243, 255],
    borderRgb: [221, 214, 254],
    titleRgb: [55, 48, 163],
    badgeClass: 'bg-indigo-50/90',
    borderClass: 'border-indigo-200',
    accentClass: 'bg-[#4F46E5]',
    titleClass: 'text-indigo-800',
  },
  {
    title: '2. Neural Dense Embeddings + Deterministic Fallback (Gemini Embedding-2)',
    whatItDid:
      'Encodes policy clauses and queries into normalized semantic vectors cached in Redis/LRU by SHA-256 hash, with concept-axis fallback.',
    whyChosen:
      'Matches everyday symptoms and paraphrases even when exact handbook terminology is omitted, while guaranteeing offline resilience.',
    accentRgb: [13, 148, 136],
    tintRgb: [240, 253, 250],
    borderRgb: [153, 246, 228],
    titleRgb: [17, 94, 89],
    badgeClass: 'bg-teal-50/90',
    borderClass: 'border-teal-200',
    accentClass: 'bg-teal-600',
    titleClass: 'text-teal-800',
  },
  {
    title: '3. Hybrid BM25 Sparse + Qdrant Cloud RRF Fusion (Qdrant + Node Engine)',
    whatItDid:
      'Combines Dense vectors with BM25 keyword scoring in Qdrant Cloud (policy_clauses), merging ranks via Reciprocal Rank Fusion.',
    whyChosen:
      'Pure semantic search misses exact IDs (Section 4.2(b), ICD-10 E11.9) and currency limits; Hybrid RRF excels across both.',
    accentRgb: [124, 58, 237],
    tintRgb: [245, 243, 255],
    borderRgb: [216, 180, 254],
    titleRgb: [91, 33, 182],
    badgeClass: 'bg-violet-50/90',
    borderClass: 'border-violet-200',
    accentClass: 'bg-violet-600',
    titleClass: 'text-violet-800',
  },
  {
    title: '4. Citation-Grounded Answer Synthesis & Gap Check (Gemini Schema)',
    whatItDid:
      'Constrains Gemini via responseSchema JSON to cite only top-5 retrieved clauses ([1]–[N]) and assign FULL/PARTIAL/INSUFFICIENT flags.',
    whyChosen:
      'Eliminates hallucinations by enforcing clickable source verification and surfacing exclusions before claim decisions.',
    accentRgb: [5, 150, 105],
    tintRgb: [236, 253, 245],
    borderRgb: [167, 243, 208],
    titleRgb: [6, 95, 70],
    badgeClass: 'bg-emerald-50/90',
    borderClass: 'border-emerald-200',
    accentClass: 'bg-emerald-600',
    titleClass: 'text-emerald-800',
  },
  {
    title: '5. Recall@K Benchmark & Faithfulness Auditing (Eval Suite + LLM Judge)',
    whatItDid:
      'Benchmarks Dense, Sparse, and Hybrid Recall@3/5 and MRR on 30 queries and uses a Gemini judge to audit citation faithfulness.',
    whyChosen:
      'Provides reviewers objective, reproducible metrics proving hybrid retrieval outperforms single-mode search.',
    accentRgb: [217, 119, 6],
    tintRgb: [255, 251, 235],
    borderRgb: [253, 230, 138],
    titleRgb: [146, 64, 14],
    badgeClass: 'bg-amber-50/90',
    borderClass: 'border-amber-200',
    accentClass: 'bg-amber-600',
    titleClass: 'text-amber-800',
  },
];

export function getExecutiveSummaryWordCount(): number {
  return [
    SUMMARY_HEADER.title,
    SUMMARY_HEADER.subtitle,
    SUMMARY_HEADER.meta,
    'APPLICATION SUMMARY',
    SUMMARY_OVERVIEW,
    'TECHNOLOGY STACK IMPLEMENTED',
    ...SUMMARY_TECH_STACK.flatMap((r) => [r.label, r.detail]),
    'ACCESS & SETUP INSTRUCTIONS',
    ...SUMMARY_ACCESS_SETUP.flatMap((r) => [r.label, r.detail]),
    'IMPLEMENTED AI SOLUTIONS — WHAT THEY DO & WHY CHOSEN',
    ...SUMMARY_AI_SOLUTIONS.flatMap((s) => [
      s.title,
      'What it did:',
      s.whatItDid,
      'Why chosen:',
      s.whyChosen,
    ]),
  ]
    .join(' ')
    .trim()
    .split(/\s+/).length;
}

export function buildExecutiveSummaryPdfDocument(): {
  doc: jsPDF;
  wordCount: number;
  pageCount: number;
} {
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  const pageWidth = 210;
  const marginX = 12;
  const contentWidth = pageWidth - marginX * 2; // 186mm

  // Subtle page background
  doc.setFillColor(248, 250, 252);
  doc.rect(0, 0, pageWidth, 297, 'F');

  // Top dark navy hero banner
  doc.setFillColor(15, 23, 42);
  doc.rect(0, 0, pageWidth, 27, 'F');

  // Vibrant indigo left stripe & emerald bottom line
  doc.setFillColor(79, 70, 229);
  doc.rect(0, 0, 4.5, 27, 'F');
  doc.setFillColor(16, 185, 129);
  doc.rect(4.5, 26.2, pageWidth - 4.5, 0.8, 'F');

  // Hero text
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(15.5);
  doc.text(SUMMARY_HEADER.title, marginX, 10.2);

  doc.setTextColor(199, 210, 254);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.8);
  doc.text(SUMMARY_HEADER.subtitle, marginX, 16.2);

  doc.setTextColor(148, 163, 184);
  doc.setFontSize(7.2);
  doc.text(SUMMARY_HEADER.meta, marginX, 21.8);

  // Overview summary card
  const ovY = 30.2;
  const ovH = 24.5;
  doc.setFillColor(238, 242, 255);
  doc.setDrawColor(199, 210, 254);
  doc.setLineWidth(0.35);
  doc.roundedRect(marginX, ovY, contentWidth, ovH, 2, 2, 'FD');

  doc.setFillColor(79, 70, 229);
  doc.rect(marginX, ovY, 2.4, ovH, 'F');

  doc.setTextColor(55, 48, 163);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.text('APPLICATION SUMMARY', marginX + 5.2, ovY + 5.2);

  doc.setTextColor(30, 41, 59);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.1);
  const ovLines = doc.splitTextToSize(SUMMARY_OVERVIEW, contentWidth - 9) as string[];
  doc.text(ovLines, marginX + 5.2, ovY + 10.0, { lineHeightFactor: 1.26 });

  // Two-column Tech Stack & Access/Setup cards
  const twoColY = 57.5;
  const twoColH = 50.0;
  const colGap = 3.2;
  const colW = (contentWidth - colGap) / 2;

  // Left card: Technology Stack
  doc.setFillColor(236, 253, 245);
  doc.setDrawColor(167, 243, 208);
  doc.setLineWidth(0.3);
  doc.roundedRect(marginX, twoColY, colW, twoColH, 1.8, 1.8, 'FD');
  doc.setFillColor(5, 150, 105);
  doc.rect(marginX, twoColY, colW, 1.6, 'F');

  doc.setTextColor(6, 95, 70);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.text('TECHNOLOGY STACK IMPLEMENTED', marginX + 3.2, twoColY + 6.2);

  let leftY = twoColY + 11.2;
  for (const row of SUMMARY_TECH_STACK) {
    doc.setFontSize(7.1);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(15, 23, 42);
    const labelStr = `${row.label}: `;
    doc.text(labelStr, marginX + 3.2, leftY);
    const labelW = doc.getTextWidth(labelStr);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(51, 65, 85);
    const wrapped = doc.splitTextToSize(row.detail, colW - 6.4 - labelW) as string[];
    doc.text(wrapped[0] ?? '', marginX + 3.2 + labelW, leftY);
    if (wrapped[1]) {
      doc.text(wrapped[1], marginX + 3.2, leftY + 3.1);
      leftY += 6.6;
    } else {
      leftY += 5.4;
    }
  }

  // Right card: Access & Setup Instructions (including Non-Sign-In)
  const rightX = marginX + colW + colGap;
  doc.setFillColor(245, 243, 255);
  doc.setDrawColor(199, 210, 254);
  doc.setLineWidth(0.3);
  doc.roundedRect(rightX, twoColY, colW, twoColH, 1.8, 1.8, 'FD');
  doc.setFillColor(79, 70, 229);
  doc.rect(rightX, twoColY, colW, 1.6, 'F');

  doc.setTextColor(55, 48, 163);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.text('ACCESS & SETUP INSTRUCTIONS', rightX + 3.2, twoColY + 6.2);

  let rightY = twoColY + 11.2;
  for (const row of SUMMARY_ACCESS_SETUP) {
    doc.setFontSize(7.1);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(15, 23, 42);
    doc.text(`${row.label}:`, rightX + 3.2, rightY);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(51, 65, 85);
    const wrapped = doc.splitTextToSize(row.detail, colW - 6.4) as string[];
    doc.text(wrapped, rightX + 3.2, rightY + 3.2, { lineHeightFactor: 1.22 });
    rightY += 3.5 + wrapped.length * 3.0 + 1.4;
  }

  // AI Solutions section header
  const secY = 114.2;
  doc.setFillColor(79, 70, 229);
  doc.rect(marginX, secY - 3.3, 2.8, 4.0, 'F');

  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.text(
    'IMPLEMENTED AI SOLUTIONS — WHAT THEY DO & WHY CHOSEN',
    marginX + 5,
    secY
  );

  // 5 structured color-coded AI solution cards
  let cursorY = 117.8;
  const solH = 29.8;
  const solGap = 2.6;

  for (const card of SUMMARY_AI_SOLUTIONS) {
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(...card.borderRgb);
    doc.setLineWidth(0.32);
    doc.roundedRect(marginX, cursorY, contentWidth, solH, 1.8, 1.8, 'FD');

    // Tinted top header bar
    doc.setFillColor(...card.tintRgb);
    doc.rect(marginX + 0.3, cursorY + 0.3, contentWidth - 0.6, 7.6, 'F');

    // Left colored stripe
    doc.setFillColor(...card.accentRgb);
    doc.rect(marginX, cursorY, 2.6, solH, 'F');

    // Card title
    doc.setTextColor(...card.titleRgb);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.7);
    doc.text(card.title, marginX + 5.4, cursorY + 5.4);

    // What it did
    const textX = marginX + 5.4;
    const textW = contentWidth - 9.0;
    doc.setFontSize(7.8);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(15, 23, 42);
    doc.text('What it did:', textX, cursorY + 12.6);
    const whatOffset = doc.getTextWidth('What it did: ');
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(51, 65, 85);
    const whatLines = doc.splitTextToSize(
      card.whatItDid,
      textW - whatOffset
    ) as string[];
    doc.text(whatLines[0] ?? '', textX + whatOffset, cursorY + 12.6);
    if (whatLines[1]) {
      doc.text(whatLines[1], textX, cursorY + 16.3);
    }

    // Why chosen
    const whyBaseY = whatLines.length > 1 ? cursorY + 21.3 : cursorY + 19.6;
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(15, 23, 42);
    doc.text('Why chosen:', textX, whyBaseY);
    const whyOffset = doc.getTextWidth('Why chosen: ');
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(51, 65, 85);
    const whyLines = doc.splitTextToSize(
      card.whyChosen,
      textW - whyOffset
    ) as string[];
    doc.text(whyLines[0] ?? '', textX + whyOffset, whyBaseY);
    if (whyLines[1]) {
      doc.text(whyLines[1], textX, whyBaseY + 3.7);
    }

    cursorY += solH + solGap;
  }

  // Bottom footer bar
  const footerY = 286.5;
  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.3);
  doc.line(marginX, footerY - 3.2, pageWidth - marginX, footerY - 3.2);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.6);
  doc.setTextColor(79, 70, 229);
  doc.text(`Live URL: ${LIVE_RENDER_URL}`, marginX, footerY + 1.0);

  doc.setFont('helvetica', 'normal');
  doc.setTextColor(100, 116, 139);
  doc.text(
    'One-Page Architecture & AI Summary  ·  Ready for Reviewer & Engineering Evaluation',
    pageWidth - marginX,
    footerY + 1.0,
    { align: 'right' }
  );

  return {
    doc,
    wordCount: getExecutiveSummaryWordCount(),
    pageCount: doc.getNumberOfPages(),
  };
}

export function downloadExecutiveSummaryPdf(): {
  fileName: string;
  wordCount: number;
  pageCount: number;
} {
  const { doc, wordCount, pageCount } = buildExecutiveSummaryPdfDocument();
  const fileName = 'PolicyClause-Executive-Summary.pdf';
  doc.save(fileName);
  return { fileName, wordCount, pageCount };
}
