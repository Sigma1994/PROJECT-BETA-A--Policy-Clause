import { Queue, Worker } from 'bullmq';
import type { ClauseCategory, DocTypeFilter, DocumentRecord } from '../types/rag.js';

export interface PdfIngestionJobPayload {
  docId: string;
  ownerId: string;
  orgId: string;
  fileName: string;
  fileType: DocumentRecord['fileType'];
  docTitle: string;
  docType: Exclude<DocTypeFilter, 'ALL'>;
  defaultCategory: Exclude<ClauseCategory, 'ALL'>;
  planTier: string;
  fileBufferBase64?: string;
  rawText?: string;
}

type JobProcessorFn = (payload: PdfIngestionJobPayload) => Promise<void>;

const MAX_LOCAL_CONCURRENCY = 2;
const localQueue: PdfIngestionJobPayload[] = [];
let activeLocalWorkers = 0;
let registeredProcessor: JobProcessorFn | null = null;

let bullQueue: Queue<PdfIngestionJobPayload> | null = null;
let bullWorker: Worker<PdfIngestionJobPayload> | null = null;

async function drainLocalQueue() {
  if (!registeredProcessor) return;
  while (activeLocalWorkers < MAX_LOCAL_CONCURRENCY && localQueue.length > 0) {
    const nextJob = localQueue.shift();
    if (!nextJob) break;
    activeLocalWorkers++;
    void (async () => {
      try {
        await registeredProcessor!(nextJob);
      } finally {
        activeLocalWorkers--;
        setImmediate(() => {
          void drainLocalQueue();
        });
      }
    })();
  }
}

export function initPdfWorkerQueue(processor: JobProcessorFn): void {
  registeredProcessor = processor;
  const redisUrl = process.env.REDIS_URL?.trim();

  if (redisUrl && !bullQueue) {
    try {
      const parsed = new URL(redisUrl);
      const connection = {
        host: parsed.hostname,
        port: Number(parsed.port || 6379),
        password: parsed.password || undefined,
      };
      bullQueue = new Queue<PdfIngestionJobPayload>('pdf-ingestion', { connection });
      bullWorker = new Worker<PdfIngestionJobPayload>(
        'pdf-ingestion',
        async (job) => {
          await processor(job.data);
        },
        { connection, concurrency: MAX_LOCAL_CONCURRENCY }
      );
      bullWorker.on('error', (err) => {
        console.warn('BullMQ worker notice:', err.message);
      });
    } catch {
      bullQueue = null;
    }
  }
}

export async function enqueuePdfIngestionJob(
  payload: PdfIngestionJobPayload
): Promise<'BULLMQ_REDIS' | 'LOCAL_ASYNC_WORKER'> {
  if (bullQueue) {
    try {
      await bullQueue.add('ingest-policy-doc', payload, {
        attempts: 2,
        backoff: { type: 'exponential', delay: 1000 },
        removeOnComplete: 50,
        removeOnFail: 50,
      });
      return 'BULLMQ_REDIS';
    } catch {
      // Fall back to bounded local async worker queue
    }
  }

  localQueue.push(payload);
  setImmediate(() => {
    void drainLocalQueue();
  });
  return 'LOCAL_ASYNC_WORKER';
}
