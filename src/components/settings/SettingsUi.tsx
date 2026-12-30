import { useId, useState, type ReactNode } from 'react';
import clsx from 'clsx';
import { ChevronIcon } from '../icons/ChevronIcon';

/**
 * The building blocks of /profile (2026-12-30): a section is a heading over
 * one ink panel of rows; a row is its label on the left and its control on the
 * right, one line each. Long pickers (theme, pieces, board) open in place from
 * a row that names the current pick.
 */

/** A switch: a styled checkbox, so it stays a real form control. */
export function Switch({
  checked,
  onChange,
  label,
  testId,
  disabled,
  id,
}: {
  id?: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  /** Accessible name when no visible <label> wraps it. */
  label?: string;
  testId?: string;
  disabled?: boolean;
}) {
  return (
    <input
      type="checkbox"
      id={id}
      aria-label={label}
      className={clsx(
        'relative h-5 w-9 shrink-0 cursor-pointer appearance-none border-2 border-text-primary bg-surface-3 transition-colors',
        'checked:bg-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-50',
        "before:absolute before:left-0.5 before:top-0.5 before:h-3 before:w-3 before:bg-text-primary before:transition-transform before:content-['']",
        'checked:before:translate-x-4',
      )}
      checked={checked}
      disabled={disabled}
      onChange={(e) => onChange(e.target.checked)}
      data-testid={testId}
    />
  );
}

/** A section of the settings page: a heading, then its panel. */
export function SettingsSection({
  id,
  title,
  intro,
  children,
  testId,
  bare = false,
}: {
  id: string;
  title: ReactNode;
  /** One short line under the heading (the section's reason to exist), never a paragraph. */
  intro?: ReactNode;
  children: ReactNode;
  testId?: string;
  /** Children draw their own frame (cards, toggle cards) instead of the row panel. */
  bare?: boolean;
}) {
  return (
    <section id={id} className="flex scroll-mt-20 flex-col gap-2" data-testid={testId} data-settings-section>
      <h2 className="heading-md">{title}</h2>
      {intro && <p className="-mt-1 text-sm text-text-primary">{intro}</p>}
      {bare ? children : <div className="panel panel-rows">{children}</div>}
    </section>
  );
}

/**
 * One setting: label left, control right. `value` is a short current-state
 * line under the label (truncated, never wrapped). On a phone a wide control
 * drops under the label rather than squeezing it.
 */
export function SettingRow({
  label,
  value,
  control,
  htmlFor,
  testId,
  stackOnPhone = false,
  children,
}: {
  label: ReactNode;
  value?: ReactNode;
  control?: ReactNode;
  htmlFor?: string;
  testId?: string;
  stackOnPhone?: boolean;
  /** Anything that belongs to the row but sits under it (an error, a form). */
  children?: ReactNode;
}) {
  const Label = htmlFor ? 'label' : 'span';
  return (
    <div className="flex flex-col gap-3 px-4 py-3" data-testid={testId}>
      <div className={clsx('flex min-h-[2.25rem] gap-x-4 gap-y-2', stackOnPhone ? 'flex-col sm:flex-row sm:items-center' : 'items-center')}>
        <span className="min-w-0 flex-1">
          <Label htmlFor={htmlFor} className="block truncate font-semibold text-text-primary">
            {label}
          </Label>
          {value != null && value !== false && <span className="block truncate text-sm text-text-primary">{value}</span>}
        </span>
        {control && <div className="flex shrink-0 items-center gap-2">{control}</div>}
      </div>
      {children}
    </div>
  );
}

/** A row that opens a picker in place; the closed row names the current pick. */
export function DisclosureRow({
  label,
  value,
  preview,
  children,
  testId,
  defaultOpen = false,
}: {
  label: ReactNode;
  value: ReactNode;
  /** A small picture of the current pick, beside the label. */
  preview?: ReactNode;
  children: ReactNode;
  testId?: string;
  defaultOpen?: boolean;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const id = useId();
  return (
    <div data-testid={testId}>
      <button
        type="button"
        className="panel-row"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((o) => !o)}
        data-testid={testId ? `${testId}-toggle` : undefined}
      >
        {preview && <span className="shrink-0">{preview}</span>}
        <span className="min-w-0 flex-1">
          <span className="block truncate font-semibold">{label}</span>
          <span className="block truncate text-sm">{value}</span>
        </span>
        <ChevronIcon className={clsx('h-4 w-4 shrink-0 transition-transform', open && 'rotate-90')} />
      </button>
      {open && (
        <div id={id} className="px-4 pb-4 pt-1">
          {children}
        </div>
      )}
    </div>
  );
}
