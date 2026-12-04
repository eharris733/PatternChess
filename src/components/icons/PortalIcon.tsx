interface IconProps {
  className?: string;
  title?: string;
}

/** A gate with a star in it: The Lord of the Board story (its titles, the Play pathway card). */
export function PortalIcon({ className, title }: IconProps) {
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
      <path d="M5 21V10a7 7 0 0 1 14 0v11" />
      <line x1="3" y1="21" x2="21" y2="21" />
      <path d="M12 9.5l1.2 2.5 2.6.3-1.9 1.8.5 2.6-2.4-1.3-2.4 1.3.5-2.6-1.9-1.8 2.6-.3z" fill="currentColor" strokeWidth={1} />
    </svg>
  );
}
