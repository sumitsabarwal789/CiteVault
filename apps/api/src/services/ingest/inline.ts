import { setTimeout as wait } from "node:timers/promises";
import { IngestPermanentError } from "./errors.js";
import type { IngestJobData } from "./process.js";
import type { IngestQueue } from "./queue.js";

export interface InlineQueue extends IngestQueue {
  /** Resolves when everything accepted so far has finished. */
  idle(): Promise<void>;
}

/**
 * Processes uploads in this process, for hosts that can't run a separate worker.
 * Nothing is saved to disk, so work is lost if the process is stopped halfway.
 */
export function createInlineQueue(run: (data: IngestJobData) => Promise<unknown>, retryDelaysMs = [2_000, 8_000]): InlineQueue {
  const running = new Set<Promise<void>>();

  async function work(data: IngestJobData) {
    for (let attempt = 0; ; attempt++) {
      try {
        await run(data);
        return;
      } catch (err) {
        // run() has already logged it and marked the document failed.
        const delay = retryDelaysMs[attempt];
        if (err instanceof IngestPermanentError || delay === undefined) return;
        await wait(delay);
      }
    }
  }

  const idle = async () => {
    while (running.size > 0) await Promise.all(running);
  };
  return {
    async enqueue(data) {
      const job: Promise<void> = work(data).finally(() => running.delete(job));
      running.add(job);
    },
    idle,
    close: idle,
  };
}
