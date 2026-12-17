import { forwardRef } from 'react';
import type { LucideIcon, LucideProps } from 'lucide-react';

export const IronBoxIcon: LucideIcon = forwardRef<SVGSVGElement, LucideProps>(
  ({ color = 'currentColor', size = 24, strokeWidth = 2, ...props }, ref) => (
    <svg
      ref={ref}
      xmlns="http://www.w3.org/2000/svg"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke={color}
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      {...props}
    >
      <path d="M3 19h18v-2a2 2 0 0 0-2-2h-8a5 5 0 0 1 5-5h3a3 3 0 0 0-3-3h-2A11 11 0 0 0 3 17v2Z" />
      <path d="M14 7V5h4" />
    </svg>
  ),
);
IronBoxIcon.displayName = 'IronBoxIcon';
