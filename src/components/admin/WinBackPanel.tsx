import { useState } from 'react';
import clsx from 'clsx';
import {
  OUTREACH_SEGMENTS,
  useMarkContacted,
  useMarkUnreachable,
  useOutreachLeads,
  useSendLichessMessage,
  type OutreachLead,
  type OutreachSegment,
} from '../../hooks/useOutreach';
import {
  OUTREACH_SEGMENT_HINT,
  OUTREACH_SEGMENT_LABEL,
  UNREACHABLE_REASON_LABEL,
} from '../../content/outreachTemplates';
import { useOutreachDraft } from './useOutreachDraft';
import { chessDmUrl, chessProfileLink } from '../../lib/chessProfileUrl';
import { Skeleton } from '../Skeleton';
import { StageBadge } from '../../routes/AnalyticsRoute';
import { ChessComQueue } from './ChessComQueue';

/**
 * Admin win-back queue: leads per funnel segment, each with an editable
 * pre-filled question. Lichess leads get "Send on Lichess" (one API call per
 * click through `admin.sendLichessMessage`, from the admin's own account,
 * capped server-side); chess.com leads (no messaging API) get "Copy + open
 * DM" per row or the `ChessComQueue` run through the segment; Google signups
 * without a handle get mailto. Never batch or schedule
 * DMs: Lichess treats bulk or unsolicited messages as spam.
 */
export function WinBackPanel() {
  const [segment, setSegment] = useState<OutreachSegment>('demo_only');
  const { data: payload, isError, error } = useOutreachLeads(segment);
  const counts = payload?.counts ?? {};
  // While a newly selected tab loads, the previous tab's payload is kept for
  // its counts; its rows belong to the other segment.
  const data = payload?.segment === segment ? payload : undefined;

  return (
    <section className="card flex flex-col gap-4">
      <header className="flex flex-col gap-1">
        <span className="label">Win-back</span>
        <p className="text-text-secondary text-xs">{OUTREACH_SEGMENT_HINT[segment]}</p>
      </header>

      <div className="flex flex-wrap gap-2" role="tablist" aria-label="Lead segment">
        {OUTREACH_SEGMENTS.map((s) => (
          <button
            key={s}
            type="button"
            role="tab"
            aria-selected={segment === s}
            onClick={() => setSegment(s)}
            className={clsx(
              'font-mono uppercase text-[10px] tracking-tight px-2 py-1 border-2 rounded-none transition-colors',
              segment === s
                ? 'bg-text-primary text-bg border-text-primary'
                : 'border-text-primary/30 text-text-primary hover:border-text-primary',
            )}
          >
            {OUTREACH_SEGMENT_LABEL[s]}
            {counts[s] != null && <span className="ml-1.5 tabular-nums">{counts[s]}</span>}
          </button>
        ))}
      </div>

      {isError && (
        <p className="text-incorrect text-sm">
          Couldn't load leads: {(error as Error)?.message ?? 'unknown error'}
        </p>
      )}
      {!data && !isError && <Skeleton className="h-40 w-full" />}
      {data && data.rows.length === 0 && (
        <p className="text-text-secondary text-sm">Nobody in this segment.</p>
      )}
      {data && segment !== 'contacted' && (
        <ChessComQueue key={segment} leads={data.rows} segment={segment} />
      )}
      {data && data.rows.length > 0 && (
        <div className="flex flex-col divide-y-2 divide-text-primary/10">
          {data.rows.map((r) => (
            <LeadRow key={r.leadKey} lead={r} segment={segment} />
          ))}
        </div>
      )}
    </section>
  );
}

function shortDate(iso: string | null): string | null {
  if (!iso) return null;
  return new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

function LeadRow({ lead, segment }: { lead: OutreachLead; segment: OutreachSegment }) {
  const mark = useMarkContacted();
  const markClosed = useMarkUnreachable();
  const send = useSendLichessMessage();
  const [copied, setCopied] = useState(false);
  const [note, setNote] = useState('');

  const draft = useOutreachDraft(lead, segment);
  const message = draft.text;
  const contacted = !!lead.contactedAt;
  const closed = !!lead.unreachableAt;
  // Lichess leads are sent from here, so the message is open to read and edit first.
  const canSend =
    lead.platform === 'lichess' && !!lead.username && !contacted && !closed && segment !== 'contacted';
  const [open, setOpen] = useState(canSend);
  const profile = lead.username ? chessProfileLink(lead.platform, lead.username) : null;
  const dm = lead.username ? chessDmUrl(lead.platform, lead.username) : null;
  const mailto = !dm && lead.email
    ? `mailto:${lead.email}?subject=${encodeURIComponent('Quick question from PatternChess')}&body=${encodeURIComponent(message)}`
    : null;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(message);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      setOpen(true); // clipboard blocked: show the text to copy by hand
    }
  };

  return (
    <div
      data-testid={`lead-${lead.leadKey}`}
      className={clsx('flex flex-col gap-2 py-3 first:pt-0', (closed || contacted) && segment !== 'contacted' && 'opacity-50')}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex flex-col min-w-0">
          <span className="text-text-primary text-sm truncate">
            {lead.username ?? lead.email ?? lead.leadKey}
          </span>
          {profile ? (
            <a
              href={profile.href}
              target="_blank"
              rel="noopener noreferrer"
              className="text-text-secondary text-[10px] truncate hover:text-text-primary underline-offset-2 hover:underline"
            >
              {profile.label}
            </a>
          ) : (
            lead.email && <span className="text-text-secondary text-[10px] truncate">{lead.email}</span>
          )}
        </div>
        <div className="flex flex-wrap items-center justify-end gap-2 shrink-0">
          {lead.attempts != null && lead.attempts > 1 && (
            <span className="text-text-secondary text-[10px] tabular-nums">×{lead.attempts}</span>
          )}
          {lead.blunders != null && lead.blunders > 0 && (
            <span className="text-text-secondary text-[10px] tabular-nums">{lead.blunders} positions</span>
          )}
          {segment === 'contacted' && lead.variant && (
            <span className="text-text-secondary text-[10px]">{lead.variant}</span>
          )}
          {segment === 'contacted' && (
            <>
              <StageBadge on={lead.signedUp} label={lead.signedUp ? 'Has account' : 'No account'} />
              <StageBadge on={lead.trainedSinceContact} label="Trained since" />
            </>
          )}
          {closed && <StageBadge on={false} label="Can't message" />}
          <span className="text-text-secondary text-xs tabular-nums">
            {contacted
              ? `Sent ${shortDate(lead.contactedAt)}`
              : shortDate(lead.lastSeen ?? lead.since)}
          </span>
        </div>
      </div>

      {lead.note && <p className="text-text-secondary text-xs">Note: {lead.note}</p>}

      {closed && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-text-primary text-xs">
            {lead.unreachableReason ? UNREACHABLE_REASON_LABEL[lead.unreachableReason] : "Can't message"}
            {lead.unreachableAt && ` · ${shortDate(lead.unreachableAt)}`}
          </span>
          <ActionButton
            disabled={markClosed.isPending}
            onClick={() => markClosed.mutate({ leadKey: lead.leadKey, undo: true })}
          >
            Undo can't message
          </ActionButton>
        </div>
      )}

      {!closed && open && (
        <>
          <textarea
            aria-label="Outreach message"
            value={message}
            onChange={(e) => draft.setText(e.target.value)}
            rows={4}
            maxLength={1000}
            className="w-full text-xs bg-bg border-2 border-text-primary/20 p-2 text-text-primary"
          />
          {segment !== 'contacted' && !contacted && (
            <div className="flex flex-wrap items-center gap-2">
              <ActionButton onClick={draft.otherVersion}>Other version</ActionButton>
              {draft.canLookUp && !draft.fact && (
                <ActionButton disabled={draft.lookingUp} onClick={draft.lookUp}>
                  {draft.lookingUp ? 'Looking…' : 'Look at their games'}
                </ActionButton>
              )}
              {draft.lookUpFailed ? (
                <span className="text-text-primary text-xs">Couldn't read their games</span>
              ) : (
                draft.lookedUpNothing && <span className="text-text-primary text-xs">Nothing stood out in their games</span>
              )}
              <span className="text-text-secondary text-[10px]">{draft.variantId}</span>
            </div>
          )}
        </>
      )}

      {send.isError && !closed && (
        <p className="text-incorrect text-xs" role="alert">
          {(send.error as Error)?.message ?? "Couldn't send"}
        </p>
      )}

      {!closed && (
      <div className="flex flex-wrap items-center gap-2">
        {canSend && (
          <ActionButton
            primary
            disabled={send.isPending || !message.trim()}
            onClick={() =>
              send.mutate({ leadKey: lead.leadKey, segment, text: message, note, variant: draft.variantId })
            }
          >
            {send.isPending ? 'Sending…' : 'Send on Lichess'}
          </ActionButton>
        )}
        <ActionButton onClick={() => setOpen((o) => !o)}>{open ? 'Hide message' : 'Message'}</ActionButton>
        <ActionButton onClick={copy}>{copied ? 'Copied' : 'Copy'}</ActionButton>
        {dm && !canSend && (
          <a
            href={dm}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => void copy()}
            className={ACTION_CLASS}
          >
            Copy + open DM
          </a>
        )}
        {mailto && (
          <a href={mailto} className={ACTION_CLASS}>
            Email
          </a>
        )}
        {segment !== 'contacted' && !contacted && (
          <input
            type="text"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Note (optional)"
            aria-label="Note"
            className="flex-1 min-w-[8rem] text-xs bg-bg border-2 border-text-primary/20 px-2 py-1 text-text-primary"
          />
        )}
        <ActionButton
          disabled={mark.isPending}
          primary={!contacted && !canSend}
          onClick={() =>
            mark.mutate({ leadKey: lead.leadKey, segment, note, undo: contacted, variant: draft.variantId })
          }
        >
          {contacted ? 'Undo contacted' : 'Mark contacted'}
        </ActionButton>
        {!contacted && segment !== 'contacted' && (
          <ActionButton
            disabled={markClosed.isPending}
            onClick={() => markClosed.mutate({ leadKey: lead.leadKey })}
          >
            Can't message
          </ActionButton>
        )}
      </div>
      )}
    </div>
  );
}

const ACTION_BASE =
  'font-mono uppercase text-[10px] tracking-tight px-2 py-1 border-2 rounded-none transition-colors disabled:opacity-50';
const ACTION_CLASS = `${ACTION_BASE} border-text-primary/30 text-text-primary hover:border-text-primary`;
const ACTION_PRIMARY_CLASS = `${ACTION_BASE} bg-text-primary text-bg border-text-primary`;

function ActionButton({
  children,
  onClick,
  disabled,
  primary,
}: {
  children: React.ReactNode;
  onClick: () => void;
  disabled?: boolean;
  primary?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={primary ? ACTION_PRIMARY_CLASS : ACTION_CLASS}
    >
      {children}
    </button>
  );
}
