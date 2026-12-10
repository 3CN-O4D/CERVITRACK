export const KIT_VIABILITY_DAYS = 25;

const VIABILITY_MS = KIT_VIABILITY_DAYS * 24 * 60 * 60 * 1000;

export function getKitViability(collectedAt: string | null | undefined, now: number) {
  if (!collectedAt) return null;
  const collectedAtMs = new Date(collectedAt).getTime();
  if (!Number.isFinite(collectedAtMs)) return null;
  const expiresAt = collectedAtMs + VIABILITY_MS;
  return {
    expiresAt,
    remainingMs: expiresAt - now,
  };
}
