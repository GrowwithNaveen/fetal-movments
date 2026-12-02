import type { SVGProps } from "react";

interface IconProps extends SVGProps<SVGSVGElement> {
  size?: number;
}

/** A swaddled baby inside a horizontal orbit, drawn for the tracker icon set. */
export function BabyRotation({ size = 24, strokeWidth = 1.7, ...props }: IconProps) {
  return <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={strokeWidth}
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
    focusable="false"
    {...props}
  >
    <circle cx="12" cy="6.2" r="3" />
    <path d="M11.2 3.3C11.2 2.3 12.8 2.2 13 3.2C13.1 3.9 12.3 4.2 11.9 3.8" />
    <path d="M9.5 9.6C7.9 10.9 7.6 13 8.8 14.6C10.1 16.3 13.2 16.6 14.9 15.3C16.4 14.1 16.1 12.5 14.6 11.5L12.6 10.2" />
    <path d="M9.8 10.5L14.7 14.9" />
    <path d="M6.1 12.8C3.6 13.5 2 14.6 2 15.9C2 18.2 6.5 20 12 20C17.5 20 22 18.2 22 15.9C22 14.6 20.5 13.5 18 12.8" />
    <path d="M9.2 17.8L12 20L9.2 22.2" />
  </svg>;
}

/** The same footprint gains one, two, or three motion arcs for a visual rating. */
export function IntensityIcon({ level, size = 36, strokeWidth = 1.7, ...props }: IconProps & { level: 1 | 2 | 3 }) {
  return <svg
    width={size}
    height={size}
    viewBox="0 0 48 48"
    fill="none"
    stroke="currentColor"
    strokeWidth={strokeWidth}
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
    focusable="false"
    {...props}
  >
    <path d="M21 17C18 18 17 23 16.7 28C16.4 32 18.6 34 21.2 33C23.8 32 24.1 27.5 25.2 24C26.8 19.5 24.5 16 21 17Z" />
    <ellipse cx="25" cy="11.7" rx="2.4" ry="3" transform="rotate(16 25 11.7)" />
    <circle cx="19.9" cy="10.1" r="1.6" />
    <circle cx="16.2" cy="12.5" r="1.35" />
    <circle cx="13.7" cy="15.7" r="1.1" />
    <path d="M30 18C34 21 34 27 30 30" />
    {level >= 2 && <path d="M34 14C41 19 41 29 34 34" />}
    {level >= 3 && <path d="M38 10C48 17 48 31 38 38" />}
  </svg>;
}
