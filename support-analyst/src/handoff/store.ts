import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { WatchHandoff } from './types.js';

export type HandoffWriter = { write(handoff: WatchHandoff): Promise<string> };

/** Atomic-ish JSON outbox under runtimeDir/handoffs (VPS volume or local). */
export class HandoffOutbox implements HandoffWriter {
  constructor(private readonly runtimeDir: string) {}

  async write(handoff: WatchHandoff): Promise<string> {
    const dir = join(this.runtimeDir, 'handoffs');
    await mkdir(dir, { recursive: true });
    const stamp = handoff.eventAt.replace(/[-:]/g, '').replace(/\.\d+Z$/, '').replace('T', '-');
    const path = join(dir, `${stamp}-${handoff.kind.toLowerCase()}-${handoff.detectorId}-${handoff.handoffId}.json`);
    const tmp = `${path}.tmp`;
    await writeFile(tmp, `${JSON.stringify(handoff, null, 2)}\n`, 'utf8');
    const { rename } = await import('node:fs/promises');
    await rename(tmp, path);
    return path;
  }
}
