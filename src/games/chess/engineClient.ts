import type { ChessState } from './chessEngine';
import type { Turn } from './brain';
import type { Answer, Ask, Line } from './fastEngine';
import type { Card, MagicTurn } from './magic';
import type { Job, Res } from './jobs';
import EngineWorker from './engine.worker?worker&inline';

/** Motor v ozadju, da plošča med razmišljanjem teče gladko. Če delavec ni dovoljen, računa v glavni niti. */
class Engine {
  private w: Worker | null = null;
  private dead = false;
  private seq = 1;
  private wait = new Map<number, { job: Job; ok: (r: Res) => void }>();

  private worker(): Worker | null {
    if (this.w || this.dead) return this.w;
    try {
      this.w = new EngineWorker();
      this.w.onmessage = (e: MessageEvent<{ id: number; res: Res }>) => {
        this.wait.get(e.data.id)?.ok(e.data.res);
        this.wait.delete(e.data.id);
      };
      this.w.onerror = () => this.fail();
    } catch {
      this.dead = true;
    }
    return this.w;
  }
  private fail(): void {
    this.dead = true;
    this.w?.terminate();
    this.w = null;
    const all = [...this.wait.values()];
    this.wait.clear();
    all.forEach((x) => void this.local(x.job).then(x.ok));
  }
  private async local(job: Job): Promise<Res> {
    await new Promise((r) => setTimeout(r, 30));
    return (await import('./jobs')).answer(job);
  }
  private run<T extends Res>(job: Job): Promise<T> {
    const w = this.worker();
    if (!w) return this.local(job) as Promise<T>;
    return new Promise((ok) => {
      const id = this.seq++;
      this.wait.set(id, { job, ok: ok as (r: Res) => void });
      w.postMessage({ id, job });
    });
  }
  /** Prekine vse, kar še teče (nova partija, izhod). */
  public reset(): void {
    if (!this.wait.size) return;
    this.wait.clear();
    this.w?.terminate();
    this.w = null;
  }
  public move = (q: Turn) => this.run<Line | null>({ kind: 'move', q });
  public magic = (q: Turn, cards: Card[]) => this.run<MagicTurn | null>({ kind: 'magic', q, cards });
  public think = (s: ChessState, ask: Ask) => this.run<Answer>({ kind: 'think', s, ask });
}
export const engine = new Engine();
