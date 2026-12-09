import { jsPDF } from 'jspdf';
import { LIVE_RENDER_URL } from './generateAboutSummaryPdf';

export interface TestSheetItem {
  id: string;
  testCase: string;
  howToRun: string;
  expectedResult: string;
}

export interface TestSheetSection {
  title: string;
  subtitle: string;
  accentRgb: [number, number, number];
  tintRgb: [number, number, number];
  borderRgb: [number, number, number];
  titleRgb: [number, number, number];
  accentClass: string;
  badgeClass: string;
  borderClass: string;
  titleClass: string;
  items: TestSheetItem[];
}

export const TEST_SHEET_HEADER = {
  title: 'PolicyClause Hybrid RAG — Complete QA & Reviewer Test Sheet',
  subtitle: `Test Directly at ${LIVE_RENDER_URL}  |  No Sign-In Required for Search & Benchmarks`,
  meta: 'Covers Claims Desk Grounding · Shared RAG & Auth Security · 30-Query Recall@K Suite · TOC Noise Filter & Build Verification',
};

export const TEST_SHEET_INTRO =
  'Use this structured checklist to verify every AI feature, security boundary, and UX improvement across PolicyClause. All Claims Desk and Engineering Lab tests run immediately without signing in; contributor upload and deletion tests use Google Sign-In.';

export const TEST_SHEET_SECTIONS: TestSheetSection[] = [
  {
    title: 'A. Claims Desk Functional & Answer Packaging Tests',
    subtitle: 'Run in Claims Desk using Quick Prompts or typed search + inline arrow button',
    accentRgb: [79, 70, 229],
    tintRgb: [238, 242, 255],
    borderRgb: [199, 210, 254],
    titleRgb: [55, 48, 163],
    accentClass: 'bg-[#4F46E5]',
    badgeClass: 'bg-indigo-50/90',
    borderClass: 'border-indigo-200',
    titleClass: 'text-indigo-800',
    items: [
      {
        id: 'T-01',
        testCase: 'Waiting Period Ruling',
        howToRun:
          '"Is pre-existing hypertension covered immediately, or is there a waiting period?"',
        expectedResult:
          'Leads with "No — 90-day waiting period" (Section 4.2(b), ICD-10 I10); [1] highlights excerpt on right.',
      },
      {
        id: 'T-02',
        testCase: 'Exclusion & Gap Flag',
        howToRun: '"Are cosmetic dental implants covered under medical plans?"',
        expectedResult:
          'Returns PARTIAL status + Adjudication Note; cites Section 6.1 (cosmetic excluded) & Section 5.4.',
      },
      {
        id: 'T-03',
        testCase: 'Multi-Clause Split + Matrix',
        howToRun:
          '"Compare Gold outpatient limits and 90-day chronic waiting period for E11.9"',
        expectedResult:
          'Splits into sub-queries, cites Sections 5.2 & 4.2(b); clicking Compare reveals Comparison Matrix.',
      },
      {
        id: 'T-04',
        testCase: 'Legal Paraphrase Recall',
        howToRun:
          '"Can we recover repair costs from a negligent third-party truck fleet?"',
        expectedResult:
          'Dense + RRF surfaces Motor Subrogation (MTR-SUB-701) despite no "subrogation" keyword.',
      },
      {
        id: 'T-05',
        testCase: 'Group Life FCL Lookup',
        howToRun: '"What is the Group Life limit before medical tests are required?"',
        expectedResult:
          'Retrieves GL-LIM-301 Free Cover Limit figure with clickable page verification.',
      },
      {
        id: 'T-06',
        testCase: 'Out-of-Scope Guardrail',
        howToRun: '"Are cryptocurrency hardware wallet losses covered?"',
        expectedResult:
          'Flags INSUFFICIENT / Not Covered in Policy Wording with zero hallucinated policy numbers.',
      },
    ],
  },
  {
    title: 'B. Shared RAG Pipeline, Google Auth & Ownership Security Tests',
    subtitle: 'Verify public readability vs. authenticated uploads & uploader-only deletion',
    accentRgb: [13, 148, 136],
    tintRgb: [240, 253, 250],
    borderRgb: [153, 246, 228],
    titleRgb: [17, 94, 89],
    accentClass: 'bg-teal-600',
    badgeClass: 'bg-teal-50/90',
    borderClass: 'border-teal-200',
    titleClass: 'text-teal-800',
    items: [
      {
        id: 'T-07',
        testCase: 'Unsigned Reviewer Access',
        howToRun: `Open ${LIVE_RENDER_URL} logged out; search & browse Documents & Qdrant`,
        expectedResult:
          'Built-in handbooks + shared contributor uploads are searchable and inspectable without login.',
      },
      {
        id: 'T-08',
        testCase: 'Upload & Sync Auth Gate',
        howToRun: 'Attempt upload or Qdrant sync while logged out (POST /api/documents/upload)',
        expectedResult:
          'Rejected with HTTP 401; UI prompts user to Sign in with Google first.',
      },
      {
        id: 'T-09',
        testCase: 'Shared Upload Propagation',
        howToRun: 'Sign in, upload a policy PDF/MD/CSV, then query it in an incognito window',
        expectedResult:
          'Indexed under PUBLIC_CORPUS (cache busted); unsigned testers immediately retrieve its clauses.',
      },
      {
        id: 'T-10',
        testCase: 'Owner-Only Delete Guard',
        howToRun: 'Try deleting another user’s shared upload vs. your own upload',
        expectedResult:
          'Blocked (HTTP 403) for non-owners; allowed for original ownerId or admin (Firestore + Qdrant).',
      },
    ],
  },
  {
    title: 'C. Automated 30-Query Hybrid Benchmark & Faithfulness Audit',
    subtitle: 'Open Engineering Workbench -> Recall@K Tab -> Run 30-Query Benchmark & Faithfulness Audit',
    accentRgb: [124, 58, 237],
    tintRgb: [245, 243, 255],
    borderRgb: [216, 180, 254],
    titleRgb: [91, 33, 182],
    accentClass: 'bg-violet-600',
    badgeClass: 'bg-violet-50/90',
    borderClass: 'border-violet-200',
    titleClass: 'text-violet-800',
    items: [
      {
        id: 'T-11',
        testCase: 'Exact-Clause Suite (EV-01–10)',
        howToRun: 'Benchmark queries with Section refs (4.2(b), 5.4) & ICD-10 (E11.9, I10)',
        expectedResult:
          'Hybrid Recall@5 matches/beats BM25 Sparse while Dense-only drops exact section codes.',
      },
      {
        id: 'T-12',
        testCase: 'Paraphrase Suite (EV-11–20)',
        howToRun: 'Everyday wording ("baby delivery in month six", "careless lorry owner")',
        expectedResult:
          'Hybrid Recall@5 matches/beats Dense Semantic where exact-keyword Sparse misses synonyms.',
      },
      {
        id: 'T-13',
        testCase: 'Tabular Limits (EV-21–30)',
        howToRun: 'KES tier caps, Free Cover Limit, KES 50,000 windscreen, 2.5% motor excess',
        expectedResult:
          'Hybrid + RRF achieves top MRR & Recall@3; Gemini Faithfulness Judge verifies 0 unsupported claims.',
      },
    ],
  },
  {
    title: 'D. PDF Noise Filtering, Claims UI & System Build Verification',
    subtitle: 'Confirms clean UX, PDF table-of-contents filtering, and production code health',
    accentRgb: [5, 150, 105],
    tintRgb: [236, 253, 245],
    borderRgb: [167, 243, 208],
    titleRgb: [6, 95, 70],
    accentClass: 'bg-emerald-600',
    badgeClass: 'bg-emerald-50/90',
    borderClass: 'border-emerald-200',
    titleClass: 'text-emerald-800',
    items: [
      {
        id: 'T-14',
        testCase: 'TOC / Front-Matter Filter',
        howToRun: 'Search after uploading a multi-page PDF with "CONTENTS FOREWORD......iii"',
        expectedResult:
          'TOC dot-leader chunks are skipped at ingestion and demoted in Qdrant/local search (not #1).',
      },
      {
        id: 'T-15',
        testCase: 'Prompt Arrow & Decluttered UI',
        howToRun: 'Type a query on Claims Desk, click inline right arrow or press Enter',
        expectedResult:
          'Inline arrow activates in indigo & submits; Ruling leads cleanly; Matrix stays hidden until pinned.',
      },
      {
        id: 'T-16',
        testCase: 'Rules, TypeCheck & Build',
        howToRun: 'eslint firestore.rules, npx tsc --noEmit, npm run build',
        expectedResult:
          'Zero TypeScript/ESLint/Vite build errors; Firebase rules deployed and API routes operational.',
      },
    ],
  },
];

export function getTestSheetTotalCount(): number {
  return TEST_SHEET_SECTIONS.reduce((sum, sec) => sum + sec.items.length, 0);
}

export function buildTestSheetPdfDocument(): {
  doc: jsPDF;
  totalTests: number;
  pageCount: number;
} {
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  const pageWidth = 210;
  const marginX = 11;
  const contentWidth = pageWidth - marginX * 2; // 188mm

  // Page background
  doc.setFillColor(248, 250, 252);
  doc.rect(0, 0, pageWidth, 297, 'F');

  // Top dark navy hero banner
  doc.setFillColor(15, 23, 42);
  doc.rect(0, 0, pageWidth, 24.5, 'F');

  doc.setFillColor(79, 70, 229);
  doc.rect(0, 0, 4.2, 24.5, 'F');
  doc.setFillColor(16, 185, 129);
  doc.rect(4.2, 23.7, pageWidth - 4.2, 0.8, 'F');

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.text(TEST_SHEET_HEADER.title, marginX, 9.2);

  doc.setTextColor(199, 210, 254);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.2);
  doc.text(TEST_SHEET_HEADER.subtitle, marginX, 14.8);

  doc.setTextColor(148, 163, 184);
  doc.setFontSize(6.9);
  doc.text(TEST_SHEET_HEADER.meta, marginX, 19.9);

  // Intro band
  const introY = 27.2;
  const introH = 12.2;
  doc.setFillColor(238, 242, 255);
  doc.setDrawColor(199, 210, 254);
  doc.setLineWidth(0.3);
  doc.roundedRect(marginX, introY, contentWidth, introH, 1.5, 1.5, 'FD');
  doc.setFillColor(79, 70, 229);
  doc.rect(marginX, introY, 2.0, introH, 'F');

  doc.setTextColor(30, 41, 59);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.2);
  const introLines = doc.splitTextToSize(TEST_SHEET_INTRO, contentWidth - 7) as string[];
  doc.text(introLines, marginX + 4.4, introY + 4.8, { lineHeightFactor: 1.24 });

  // Render the 4 structured test sections cleanly to fit 1 A4 page
  let cursorY = 41.8;
  const idW = 10.5;
  const nameW = 34.5;
  const promptW = 63.0;
  const expW = contentWidth - idW - nameW - promptW - 6.5; // ~73.5mm

  for (const sec of TEST_SHEET_SECTIONS) {
    const headerH = 7.6;
    const rowH = sec.items.length >= 6 ? 9.6 : sec.items.length >= 4 ? 10.2 : 10.8;
    const totalBoxH = headerH + 4.8 + sec.items.length * rowH + 1.6;

    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(...sec.borderRgb);
    doc.setLineWidth(0.3);
    doc.roundedRect(marginX, cursorY, contentWidth, totalBoxH, 1.6, 1.6, 'FD');

    // Tinted section header
    doc.setFillColor(...sec.tintRgb);
    doc.rect(marginX + 0.3, cursorY + 0.3, contentWidth - 0.6, headerH, 'F');

    doc.setFillColor(...sec.accentRgb);
    doc.rect(marginX, cursorY, 2.2, totalBoxH, 'F');

    doc.setTextColor(...sec.titleRgb);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.3);
    doc.text(sec.title, marginX + 4.5, cursorY + 5.1);

    doc.setTextColor(100, 116, 139);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.8);
    doc.text(sec.subtitle, pageWidth - marginX - 3.0, cursorY + 5.1, {
      align: 'right',
    });

    // Column subheaders
    const colHeadY = cursorY + headerH + 3.4;
    const xId = marginX + 4.2;
    const xName = xId + idW;
    const xPrompt = xName + nameW;
    const xExp = xPrompt + promptW;

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.5);
    doc.setTextColor(100, 116, 139);
    doc.text('ID', xId, colHeadY);
    doc.text('TEST CASE', xName, colHeadY);
    doc.text('HOW TO TEST / PROMPT', xPrompt, colHeadY);
    doc.text('EXPECTED PASS CRITERIA', xExp, colHeadY);

    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.2);
    doc.line(marginX + 3.0, colHeadY + 1.2, pageWidth - marginX - 1.5, colHeadY + 1.2);

    let rowY = colHeadY + 4.5;
    sec.items.forEach((item, idx) => {
      if (idx > 0) {
        doc.setDrawColor(241, 245, 249);
        doc.line(marginX + 3.0, rowY - 3.3, pageWidth - marginX - 1.5, rowY - 3.3);
      }

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.2);
      doc.setTextColor(...sec.accentRgb);
      doc.text(item.id, xId, rowY);

      doc.setFont('helvetica', 'bold');
      doc.setTextColor(15, 23, 42);
      const nameLines = doc.splitTextToSize(item.testCase, nameW - 2.2) as string[];
      doc.text(nameLines.slice(0, 2), xName, rowY, { lineHeightFactor: 1.2 });

      doc.setFont('helvetica', 'normal');
      doc.setTextColor(51, 65, 85);
      const promptLines = doc.splitTextToSize(item.howToRun, promptW - 2.4) as string[];
      doc.text(promptLines.slice(0, 2), xPrompt, rowY, { lineHeightFactor: 1.2 });

      doc.setTextColor(30, 41, 59);
      const expLines = doc.splitTextToSize(item.expectedResult, expW - 1.0) as string[];
      doc.text(expLines.slice(0, 2), xExp, rowY, { lineHeightFactor: 1.2 });

      rowY += rowH;
    });

    cursorY += totalBoxH + 2.8;
  }

  // Footer
  const footerY = 289.2;
  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.25);
  doc.line(marginX, footerY - 3.0, pageWidth - marginX, footerY - 3.0);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.3);
  doc.setTextColor(79, 70, 229);
  doc.text(`Live URL: ${LIVE_RENDER_URL}`, marginX, footerY + 0.8);

  doc.setFont('helvetica', 'normal');
  doc.setTextColor(100, 116, 139);
  doc.text(
    `${getTestSheetTotalCount()} End-to-End Verification Checks  ·  Claims Desk, Security, Benchmark & Build QA`,
    pageWidth - marginX,
    footerY + 0.8,
    { align: 'right' }
  );

  return {
    doc,
    totalTests: getTestSheetTotalCount(),
    pageCount: doc.getNumberOfPages(),
  };
}

export function downloadTestSheetPdf(): {
  fileName: string;
  totalTests: number;
  pageCount: number;
} {
  const { doc, totalTests, pageCount } = buildTestSheetPdfDocument();
  const fileName = 'PolicyClause-QA-Test-Sheet.pdf';
  doc.save(fileName);
  return { fileName, totalTests, pageCount };
}
