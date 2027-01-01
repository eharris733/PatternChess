interface IconProps {
  className?: string;
  title?: string;
}

/** TikTok glyph (hand-drawn, InstagramIcon's stroke style): a music note with the flag curling off its stem. */
export function TikTokIcon({ className, title }: IconProps) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      role={title ? 'img' : undefined}
      aria-hidden={title ? undefined : true}
      aria-label={title}
      className={className}
    >
      {title && <title>{title}</title>}
      <path d="M13 3v12.5a3.5 3.5 0 1 1-3.5-3.5" />
      <path d="M13 3c.4 2.6 2.3 4.5 5 4.8" />
    </svg>
  );
}
