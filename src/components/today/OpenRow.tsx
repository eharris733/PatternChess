import type { ReactNode } from 'react';
import clsx from 'clsx';
import { ChevronIcon } from '../icons/ChevronIcon';

interface RowProps {
  id: string;
  icon: ReactNode;
  title: string;
  /** One short line about the player. */
  fact?: ReactNode;
}

function RowFace({ icon, title, fact, open }: Omit<RowProps, 'id'> & { open?: boolean }) {
  return (
    <>
      <span className="shrink-0 text-gold-dark [&>svg]:h-6 [&>svg]:w-6">{icon}</span>
      <span className="min-w-0 flex-1">
        <span className="block font-semibold">{title}</span>
        {fact && <span className="block text-sm">{fact}</span>}
      </span>
      <ChevronIcon className={clsx('h-4 w-4 shrink-0 transition-transform', open && 'rotate-90')} />
    </>
  );
}

/** A dashboard row that opens in place. */
export function OpenRow({ id, icon, title, fact, open, onToggle, children }: RowProps & { open: boolean; onToggle: () => void; children: ReactNode }) {
  return (
    <li id={id} className="scroll-mt-20" data-testid={`row-${id}`}>
      <button
        type="button"
        className="panel-row"
        aria-expanded={open}
        aria-controls={`${id}-detail`}
        onClick={onToggle}
        data-testid={`row-${id}-toggle`}
      >
        <RowFace icon={icon} title={title} fact={fact} open={open} />
      </button>
      {open && (
        <div id={`${id}-detail`} className="flex flex-col gap-3 px-4 pb-4 pt-1 text-text-primary" data-testid={`row-${id}-detail`}>
          {children}
        </div>
      )}
    </li>
  );
}

/** A dashboard row that goes somewhere. */
export function LinkRow({ id, icon, title, fact, onClick }: RowProps & { onClick: () => void }) {
  return (
    <li data-testid={`row-${id}`}>
      <button type="button" className="panel-row" onClick={onClick} data-testid={`row-${id}-open`}>
        <RowFace icon={icon} title={title} fact={fact} />
      </button>
    </li>
  );
}

/** The quiet link under an opened row's button. */
export function RowLink({ children, onClick, expanded, testId }: { children: ReactNode; onClick: () => void; expanded?: boolean; testId?: string }) {
  return (
    <button
      type="button"
      className="min-h-11 self-start text-sm text-text-primary underline underline-offset-2 hover:text-gold-dark"
      onClick={onClick}
      aria-expanded={expanded}
      data-testid={testId}
    >
      {children}
    </button>
  );
}
