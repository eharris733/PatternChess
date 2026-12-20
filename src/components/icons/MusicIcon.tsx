/** A pair of notes, struck through when the music is off. */
export function MusicIcon({ off = false, className }: { off?: boolean; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="square" aria-hidden>
      <path d="M9 18V6l11-2v12" />
      <circle cx="6.5" cy="18" r="2.5" fill="currentColor" />
      <circle cx="17.5" cy="16" r="2.5" fill="currentColor" />
      {off && <path d="M3 3l18 18" strokeWidth="2.5" />}
    </svg>
  );
}
