import { useState } from 'react';
import {
  useMarkContacted,
  useMarkUnreachable,
  type OutreachLead,
  type OutreachSegment,
} from '../../hooks/useOutreach';
import { useOutreachDraft } from './useOutreachDraft';
import { chessDmUrl } from '../../lib/chessProfileUrl';

/** The one tab every chess.com compose page opens in, so the queue reuses it. */
const COMPOSE_WINDOW = 'pc-chesscom-compose';

/**
 * chess.com win-back queue (chess.com has no messaging API, and a page can't
 * type into another site): each step copies the question and opens the lead's
 * compose page in one reused tab; you paste, press Send, come back and click
 * "Sent, next", which marks the lead contacted and shows the next one. The
 * leads are a snapshot taken at start, so a refetch never reshuffles the run.
 */
export function ChessComQueue({ leads, segment }: { leads: OutreachLead[]; segment: OutreachSegment }) {
  const [run, setRun] = useState<OutreachLead[] | null>(null);
  const [index, setIndex] = useState(0);
  const [sent, setSent] = useState(0);

  const pending = leads.filter(
    (l) => l.platform === 'chesscom' && !!l.username && !l.contactedAt && !l.unreachableAt,
  );

  const advance = () => {
    const next = index + 1;
    if (!run || next >= run.length) setRun(null);
    else setIndex(next);
  };

  if (!run) {
    if (pending.length === 0 && sent === 0) return null;
    return (
      <div className="flex flex-wrap items-center gap-2 border-2 border-text-primary/20 p-2" data-testid="chesscom-queue">
        {sent > 0 && <span className="text-text-primary text-xs">Queue done: {sent} sent.</span>}
        {pending.length > 0 && (
          <button
            type="button"
            className={PRIMARY}
            onClick={() => {
              setRun(pending);
              setIndex(0);
              setSent(0);
            }}
          >
            Message chess.com leads ({pending.length})
          </button>
        )}
      </div>
    );
  }

  return (
    <QueueStep
      key={run[index].leadKey}
      lead={run[index]}
      segment={segment}
      position={index + 1}
      total={run.length}
      onStop={() => setRun(null)}
      onSent={() => {
        setSent((n) => n + 1);
        advance();
      }}
      onSkip={advance}
    />
  );
}

/**
 * One lead in the queue. Its message waits for the look at their public
 * games (a demo lead's opening fact), so each step is: read, edit, then
 * "Copy + open chess.com" (a click, so the clipboard and the popup are allowed).
 */
function QueueStep({
  lead,
  segment,
  position,
  total,
  onStop,
  onSent,
  onSkip,
}: {
  lead: OutreachLead;
  segment: OutreachSegment;
  position: number;
  total: number;
  onStop: () => void;
  onSent: () => void;
  onSkip: () => void;
}) {
  const draft = useOutreachDraft(lead, segment, true);
  const [opened, setOpened] = useState(false);
  const [copyFailed, setCopyFailed] = useState(false);
  const mark = useMarkContacted();
  const markClosed = useMarkUnreachable();

  const copyAndOpen = () => {
    setCopyFailed(false);
    navigator.clipboard?.writeText(draft.text).catch(() => setCopyFailed(true));
    window.open(chessDmUrl('chesscom', lead.username!) ?? undefined, COMPOSE_WINDOW);
    setOpened(true);
  };

  return (
    <div className="flex flex-col gap-2 border-2 border-text-primary p-3" data-testid="chesscom-queue">
      <div className="flex items-center justify-between gap-2">
        <span className="label">
          chess.com {position} of {total}: {lead.username}
        </span>
        <button type="button" className={ACTION} onClick={onStop}>
          Stop
        </button>
      </div>
      <textarea
        aria-label="chess.com message"
        value={draft.text}
        onChange={(e) => draft.setText(e.target.value)}
        rows={4}
        className="w-full text-xs bg-bg border-2 border-text-primary/20 p-2 text-text-primary"
      />
      <p className="text-text-primary text-xs">
        {draft.lookingUp
          ? 'Looking at their games…'
          : opened
            ? copyFailed
              ? "Copying failed: select the text above, copy it, paste it on chess.com and press Send, then come back here."
              : 'Copied. Paste it on chess.com (Cmd+V), press Send, then come back here.'
            : 'Read it, then copy it and open their chess.com messages.'}
      </p>
      {mark.isError && (
        <p className="text-incorrect text-xs" role="alert">
          Couldn't mark the last lead contacted: {(mark.error as Error)?.message}. Mark it in the list.
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        {opened ? (
          <>
            <button
              type="button"
              className={PRIMARY}
              onClick={() => {
                mark.mutate({ leadKey: lead.leadKey, segment, note: 'chess.com (queue)', variant: draft.variantId });
                onSent();
              }}
            >
              {position < total ? 'Sent, next' : 'Sent, finish'}
            </button>
            <button type="button" className={ACTION} onClick={copyAndOpen}>
              Copy + open again
            </button>
          </>
        ) : (
          <button type="button" className={PRIMARY} disabled={draft.lookingUp} onClick={copyAndOpen}>
            Copy + open chess.com
          </button>
        )}
        <button type="button" className={ACTION} onClick={draft.otherVersion}>
          Other version
        </button>
        <button type="button" className={ACTION} onClick={onSkip}>
          Skip
        </button>
        <button
          type="button"
          className={ACTION}
          onClick={() => {
            markClosed.mutate({ leadKey: lead.leadKey });
            onSkip();
          }}
        >
          Can't message, next
        </button>
        <span className="text-text-secondary text-[10px]">{draft.variantId}</span>
      </div>
    </div>
  );
}

const BASE =
  'font-mono uppercase text-[10px] tracking-tight px-2 py-1 border-2 rounded-none transition-colors disabled:opacity-50';
const ACTION = `${BASE} border-text-primary/30 text-text-primary hover:border-text-primary`;
const PRIMARY = `${BASE} bg-text-primary text-bg border-text-primary`;
