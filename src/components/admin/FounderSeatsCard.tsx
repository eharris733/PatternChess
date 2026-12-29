import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../../auth/useAuth';
import { isAdminEmail } from '../../auth/admin';
import { supabaseService } from '../../services/supabaseService';
import { FOUNDER_SEATS } from '../../lib/baronOffers';
import { backfillFounderSeats, type FounderSeatBackfill } from '../../services/db/supporters';

/**
 * The first 100 Barons (admin only), in seat order: who to email, and the
 * two founder perks to tick off, the call and the written diagnosis of their
 * games. Counts this deployment's payment mode (test seats on a preview).
 */
export function FounderSeatsCard() {
  const { user } = useAuth();
  const admin = !!user && isAdminEmail(user.email);
  const qc = useQueryClient();
  const key = ['admin', 'founderSeats', user?.id];
  const { data } = useQuery({
    queryKey: key,
    enabled: admin,
    staleTime: 60_000,
    retry: false,
    queryFn: () => supabaseService.getAdminFounderSeats(),
  });
  const mark = useMutation({
    mutationFn: (v: { userId: string; perk: 'call' | 'diagnosis'; done: boolean }) =>
      supabaseService.markFounderPerk(v.userId, v.perk, v.done),
    onSettled: () => qc.invalidateQueries({ queryKey: key }),
  });
  // Seats for Barons from before seats existed (and grant Barons): preview, then give.
  const [preview, setPreview] = useState<FounderSeatBackfill | null>(null);
  const backfill = useMutation({
    mutationFn: (dryRun: boolean) => backfillFounderSeats(dryRun),
    onSuccess: (res) => setPreview(res.dryRun ? res : null),
    onSettled: () => qc.invalidateQueries({ queryKey: key }),
  });
  if (!data) return null;
  const owed = data.filter((r) => !r.callDoneAt || !r.diagnosisSentAt).length;

  return (
    <section className="card flex flex-col gap-3" data-testid="founder-seats-card">
      <header className="flex items-baseline justify-between gap-3">
        <span className="label">Founder seats</span>
        <span className="font-mono text-xs text-text-primary">
          {data.length} of {FOUNDER_SEATS} taken · {owed} owed a call or diagnosis
        </span>
      </header>
      <div className="flex flex-col gap-2" data-testid="founder-seats-backfill">
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className="btn-outline" disabled={backfill.isPending} onClick={() => backfill.mutate(true)}>
            Preview seats for current Barons
          </button>
          {preview && preview.given.length > 0 && (
            <button type="button" className="btn-primary" disabled={backfill.isPending} onClick={() => backfill.mutate(false)}>
              Give {preview.given.length} seats
            </button>
          )}
        </div>
        {preview && (
          <p className="text-sm text-text-primary">
            {preview.given.length === 0
              ? 'Every current Baron already has a seat.'
              : preview.given.map((g) => `#${g.seat} ${g.label} (${g.source})`).join(', ')}
            {preview.unseated > 0 && ` · ${preview.unseated} without a seat once the ${FOUNDER_SEATS} are gone`}
          </p>
        )}
      </div>
      {data.length === 0 ? (
        <p className="text-sm text-text-primary">No founder seats yet. The next Baron gets seat 1.</p>
      ) : (
        <table className="w-full text-sm">
          <thead>
            <tr className="font-mono uppercase text-[10px] tracking-tight text-text-primary">
              <th className="text-left font-normal pb-2">Seat</th>
              <th className="text-left font-normal pb-2">Player</th>
              <th className="text-left font-normal pb-2">Email</th>
              <th className="text-left font-normal pb-2">Plan</th>
              <th className="text-center font-normal pb-2">Call</th>
              <th className="text-center font-normal pb-2">Diagnosis</th>
            </tr>
          </thead>
          <tbody>
            {data.map((r) => (
              <tr key={r.userId} className="border-t border-text-primary/10">
                <td className="py-1.5 font-mono">#{r.seat}</td>
                <td className="py-1.5">{r.label}</td>
                <td className="py-1.5">
                  {r.email ? (
                    <a className="underline" href={`mailto:${r.email}`}>
                      {r.email}
                    </a>
                  ) : (
                    'no address'
                  )}
                </td>
                <td className="py-1.5 font-mono text-xs">{r.source}</td>
                {(['call', 'diagnosis'] as const).map((perk) => {
                  const done = perk === 'call' ? !!r.callDoneAt : !!r.diagnosisSentAt;
                  return (
                    <td key={perk} className="py-1.5 text-center">
                      <input
                        type="checkbox"
                        aria-label={`${perk} done for seat ${r.seat}`}
                        checked={done}
                        disabled={mark.isPending}
                        onChange={() => mark.mutate({ userId: r.userId, perk, done: !done })}
                      />
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
