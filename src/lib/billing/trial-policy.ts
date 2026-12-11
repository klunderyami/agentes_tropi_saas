import 'server-only';

export const FREE_TRIAL = Object.freeze({
  durationDays: 5,
  maxRuns: 25,
  maxAgents: 10,
  maxGeneratedImages: 0,
  maxGeneratedVideos: 0,
  requiresCard: false,
} as const);

export function trialAccess(trial: { startsAt: string; endsAt: string; usedRuns: number } | null, now = Date.now()) {
  if (!trial) return { allowed: false, reason: 'SUBSCRIPTION_REQUIRED', remainingRuns: 0, remainingDays: 0 };
  const start = Date.parse(trial.startsAt);
  const end = Date.parse(trial.endsAt);
  if (!Number.isFinite(now) || !Number.isFinite(start) || !Number.isFinite(end)
    || end - start !== FREE_TRIAL.durationDays * 86400000 || now < start
    || !Number.isSafeInteger(trial.usedRuns) || trial.usedRuns < 0) {
    return { allowed: false, reason: 'TRIAL_INVALID', remainingRuns: 0, remainingDays: 0 };
  }
  const remainingDays = Math.max(0, Math.ceil((end-now)/86400000));
  const remainingRuns = Math.max(0, FREE_TRIAL.maxRuns-trial.usedRuns);
  const reason = now >= end ? 'TRIAL_EXPIRED' : remainingRuns === 0 ? 'TRIAL_LIMIT' : 'TRIAL_ACTIVE';
  return { allowed: reason === 'TRIAL_ACTIVE', reason, remainingDays, remainingRuns };
}
// Presentation helper only. Database reservation must enforce trial expiry,
// cumulative quota, one-time eligibility and paid subscription precedence.
