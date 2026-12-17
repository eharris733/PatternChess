interface VideoIconProps {
  className?: string;
  title?: string;
}

// A video camera (body + lens), in currentColor. Used by the lesson player's Video button.
export function VideoIcon({ className, title }: VideoIconProps) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      role={title ? 'img' : undefined}
      aria-hidden={title ? undefined : true}
      aria-label={title}
      className={className}
    >
      {title && <title>{title}</title>}
      <rect x="2.5" y="6" width="13" height="12" fill="none" stroke="currentColor" strokeWidth={2} />
      <path d="M16 10.5l5.5-3.5v10l-5.5-3.5z" fill="currentColor" />
    </svg>
  );
}
