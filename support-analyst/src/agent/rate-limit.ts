import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

type RateState = {
  creates: Array<{ at: string; fingerprint: string; identifier?: string }>;
};

export class AgentActionState {
  constructor(private readonly runtimeDir: string) {}

  private path(): string {
    return join(this.runtimeDir, 'agent', 'action-state.json');
  }

  async load(): Promise<RateState> {
    try {
      const raw = JSON.parse(await readFile(this.path(), 'utf8')) as RateState;
      return { creates: Array.isArray(raw.creates) ? raw.creates : [] };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { creates: [] };
      return { creates: [] };
    }
  }

  async save(state: RateState): Promise<void> {
    const dir = join(this.runtimeDir, 'agent');
    await mkdir(dir, { recursive: true });
    const path = this.path();
    const tmp = `${path}.tmp`;
    await writeFile(tmp, `${JSON.stringify(state, null, 2)}\n`, 'utf8');
    await rename(tmp, path);
  }

  async canCreate(fingerprint: string, maxPerHour: number, now: Date): Promise<{ ok: true } | { ok: false; reason: string; existing?: string }> {
    const state = await this.load();
    const existing = state.creates.find((item) => item.fingerprint === fingerprint);
    if (existing) return { ok: false, reason: 'fingerprint already used', existing: existing.identifier };
    const cutoff = now.getTime() - 3_600_000;
    const recent = state.creates.filter((item) => Date.parse(item.at) >= cutoff);
    if (recent.length >= maxPerHour) return { ok: false, reason: 'hourly plane create limit reached' };
    return { ok: true };
  }

  async recordCreate(fingerprint: string, identifier: string | undefined, now: Date): Promise<void> {
    const state = await this.load();
    const cutoff = now.getTime() - 86_400_000;
    state.creates = [
      ...state.creates.filter((item) => Date.parse(item.at) >= cutoff && item.fingerprint !== fingerprint),
      { at: now.toISOString(), fingerprint, identifier },
    ];
    await this.save(state);
  }
}
