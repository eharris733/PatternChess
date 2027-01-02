interface IconProps {
  className?: string;
  title?: string;
}

/** Podium: the leaderboards (the trophy is achievements' since 2027-01-01). */
export function PodiumIcon({ className, title }: IconProps) {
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
      <path d="M9 9h6v11H9z" />
      <path d="M3 13h6v7H3z" />
      <path d="M15 15h6v5h-6z" />
      <path d="M12 3.5l.9 1.8 2 .3-1.45 1.4.35 2-1.8-.95-1.8.95.35-2L9.1 5.6l2-.3z" />
    </svg>
  );
}
