import type { SVGProps } from 'react';
import { BRILLIANT_HEX } from '../../review/moveClassStyle';

/** The Brilliant mark: "!!" on the teal-blue square (src/review/moveClassStyle.ts). */
export function BrilliantIcon({
  title,
  ...props
}: SVGProps<SVGSVGElement> & { title?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      aria-hidden={title ? undefined : true}
      role={title ? 'img' : undefined}
      shapeRendering="crispEdges"
      {...props}
    >
      {title && <title>{title}</title>}
      <rect x="2" y="2" width="20" height="20" fill={BRILLIANT_HEX} stroke="currentColor" strokeWidth="2" />
      <rect x="7.5" y="6" width="3" height="8" fill="#fff" />
      <rect x="7.5" y="15.5" width="3" height="3" fill="#fff" />
      <rect x="13.5" y="6" width="3" height="8" fill="#fff" />
      <rect x="13.5" y="15.5" width="3" height="3" fill="#fff" />
    </svg>
  );
}
