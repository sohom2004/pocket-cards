/**
 * What reading one page may cost. Parsing runs without a pause, so no timer can stop it: every loop
 * whose length the website decides asks here before it goes on. The count is the real limit and gives
 * the same answer on every run; the clock only catches work that was not counted.
 */

/** Large real pages (GitHub, Stripe) reach a little over half of this. One unit is roughly 50 ns. */
const MAX_WORK = 12_000_000;
/** CPU time of the reader itself, so a busy machine does not make a normal page look too heavy. */
const MAX_CPU_MS = 800;
const LOOK_EVERY = 10_000;

/** From Node 22.19 on; older versions fall back to wall time. */
const thread = process as { threadCpuUsage?: () => NodeJS.CpuUsage };
const cpuMs = (): number => {
  const u = thread.threadCpuUsage?.();
  if (!u) return performance.now();
  return (u.user + u.system) / 1000;
};

export class Budget {
  /** Set once a limit was hit: from then on the reader finishes with what it has. */
  spent = false;
  work = 0;
  private look = LOOK_EVERY;
  /** Time taken so far. What another thread did for the same page is added to it. */
  usedMs = 0;
  private startedAt: number | null = null;

  constructor(private readonly maxWork = MAX_WORK, private readonly maxMs = MAX_CPU_MS) {}

  /** Pays for `units` of work. False: stop here. */
  spend(units = 1): boolean {
    if (this.spent) return false;
    this.work += units;
    if (this.work > this.maxWork) this.spent = true;
    else if (this.work > this.look) {
      this.look = this.work + LOOK_EVERY;
      this.check();
    }
    return !this.spent;
  }

  /** Runs one uninterrupted piece of the page's analysis against the clock. Time spent waiting between pieces is free. */
  run<T>(job: () => T): T {
    if (this.startedAt !== null) return job();
    this.startedAt = cpuMs();
    try {
      return job();
    } finally {
      this.check();
      this.usedMs += cpuMs() - this.startedAt;
      this.startedAt = null;
    }
  }

  private check(): void {
    if (this.startedAt !== null && this.usedMs + cpuMs() - this.startedAt > this.maxMs) this.spent = true;
  }
}
