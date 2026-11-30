/**
 * Orders profile reads against local writes, so a read that was already in
 * flight when the player changed a setting can never put the old value back.
 *
 * The bug it fixes (2026-11-29): picking Casual on the onboarding screen and
 * pressing "Start today's plan" right away started /training on the old
 * Regular profile, and a profile re-read that left before the write landed
 * could overwrite the new plan with the stale row. iOS mirrors this in
 * `ProfileFreshness` (ios/PatternChess/App/AppModel.swift).
 *
 * - `beginRead()` before a fetch, `canApply(token)` when it returns: a read
 *   applies only if no write started since and none is still pending.
 * - `beginWrite()` when a local change is shown; call the returned `end`
 *   once the server write settles (success or failure).
 */
export class ProfileFreshness {
  private writes = 0;
  private pending = 0;

  beginRead(): number {
    return this.writes;
  }

  canApply(token: number): boolean {
    return token === this.writes && this.pending === 0;
  }

  beginWrite(): () => void {
    this.writes += 1;
    this.pending += 1;
    let ended = false;
    return () => {
      if (ended) return;
      ended = true;
      this.pending -= 1;
    };
  }
}
