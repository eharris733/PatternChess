interface IconProps {
  className?: string;
  title?: string;
}

/** A bishop's mitre with a mask band: Bishopman, for Play (the bot ladder). */
export function BishopmanIcon({ className, title }: IconProps) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinejoin="round"
      strokeLinecap="round"
      role={title ? 'img' : undefined}
      aria-hidden={title ? undefined : true}
      aria-label={title}
      className={className}
    >
      {title && <title>{title}</title>}
      {/* finial */}
      <circle cx="12" cy="3" r="1.25" />
      {/* mitre */}
      <path d="M7 14c0-4.5 2-7.5 5-9.5 3 2 5 5 5 9.5" />
      <path d="M10.5 7.5l3 3" />
      {/* mask band with eye slits */}
      <path d="M6.5 12.5h11" />
      <path d="M9 12.5v1M15 12.5v1" />
      {/* collar + base */}
      <path d="M7 14h10l1 4H6z" />
      <path d="M4.5 20.5h15" />
    </svg>
  );
}
