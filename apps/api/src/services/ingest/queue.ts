import { Queue } from "bullmq";
import type { IngestJobData } from "./process.js";

export const INGEST_QUEUE = "document-ingest";

/** What the API needs from the queue; tests substitute an in-memory fake. */
export interface IngestQueue {
  enqueue(data: IngestJobData): Promise<void>;
  close(): Promise<void>;
}

export function createIngestQueue(redisUrl: string, name: string = INGEST_QUEUE): IngestQueue {
  const queue = new Queue<IngestJobData>(name, {
    connection: { url: redisUrl, maxRetriesPerRequest: null },
    defaultJobOptions: {
      attempts: 3,
      backoff: { type: "exponential", delay: 5_000 },
      removeOnComplete: { age: 24 * 3600, count: 1_000 },
      removeOnFail: { age: 7 * 24 * 3600 },
    },
  });
  return {
    async enqueue(data) {
      // jobId dedupes: re-enqueueing a document already waiting is a no-op.
      await queue.add("ingest", data, { jobId: `doc-${data.docId}` });
    },
    async close() {
      await queue.close();
    },
  };
}
