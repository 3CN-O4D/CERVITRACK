'use client';

import { useEffect, useState } from 'react';
import { getKitViability, KIT_VIABILITY_DAYS } from '@/lib/kit-viability';

interface KitViabilityNoticeProps {
  status: string;
  collectedAt?: string | null;
  processedAt?: string | null;
  now?: number;
}

function formatDuration(milliseconds: number) {
  const minutes = Math.floor(Math.abs(milliseconds) / 60000);
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor((minutes % 1440) / 60);
  const remainingMinutes = minutes % 60;
  return `${days}d ${hours}h ${remainingMinutes}m`;
}

export default function KitViabilityNotice({
  status,
  collectedAt,
  processedAt,
  now,
}: KitViabilityNoticeProps) {
  const [currentTime, setCurrentTime] = useState(0);

  useEffect(() => {
    if (now !== undefined) return;
    const updateTime = () => setCurrentTime(Date.now());
    const initialUpdate = window.setTimeout(updateTime, 0);
    const interval = setInterval(updateTime, 60000);
    return () => {
      window.clearTimeout(initialUpdate);
      clearInterval(interval);
    };
  }, [now]);

  if (status === 'REGISTERED' || status === 'PAIRED') {
    return (
      <div className="mt-3 rounded-lg border border-sky-200 bg-sky-50 p-3 text-xs text-sky-800">
        <span className="font-semibold">Sample viability:</span> the {KIT_VIABILITY_DAYS}-day window starts when collection is recorded.
      </div>
    );
  }

  if (!collectedAt) {
    if (status === 'UNREGISTERED') return null;
    return (
      <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">
        Collection time is unavailable, so sample viability cannot be calculated. Please verify the kit record.
      </div>
    );
  }

  const evaluatedAt = now ?? currentTime;
  if (!evaluatedAt) return null;

  const viability = getKitViability(collectedAt, evaluatedAt);
  if (!viability) {
    return (
      <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">
        Collection time is invalid, so sample viability cannot be calculated. Please verify the kit record.
      </div>
    );
  }

  const processedAtMs = processedAt ? new Date(processedAt).getTime() : Number.NaN;
  const processed = status === 'PROCESSED';
  const referenceTime = processed && Number.isFinite(processedAtMs) ? processedAtMs : evaluatedAt;
  const remainingMs = viability.expiresAt - referenceTime;
  const expired = remainingMs <= 0;
  const message = processed
    ? expired
      ? `Processed after the ${KIT_VIABILITY_DAYS}-day viability window had expired.`
      : `Processed with ${formatDuration(remainingMs)} remaining in the ${KIT_VIABILITY_DAYS}-day viability window.`
    : expired
      ? `The ${KIT_VIABILITY_DAYS}-day viability window expired ${formatDuration(remainingMs)} ago.`
      : `${formatDuration(remainingMs)} remaining in the ${KIT_VIABILITY_DAYS}-day viability window.`;
  const tone = expired
    ? 'border-red-200 bg-red-50 text-red-800'
    : processed
      ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
      : 'border-amber-200 bg-amber-50 text-amber-800';

  return (
    <div className={`mt-3 rounded-lg border p-3 text-xs ${tone}`}>
      <span className="font-semibold">Sample viability:</span> {message}
    </div>
  );
}
