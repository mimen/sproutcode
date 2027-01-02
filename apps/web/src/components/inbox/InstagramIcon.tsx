import { type SVGProps, useId } from "react";

const SUNSET = [
  ["0", "#FEDA75"],
  [".3", "#FA7E1E"],
  [".55", "#D62976"],
  [".8", "#962FBF"],
  ["1", "#4F5BD5"],
] as const;
const MARK = "#fff";

/** Instagram's own mark, beside the real ones of the other apps a message goes out through. */
export function InstagramIcon(props: SVGProps<SVGSVGElement>) {
  const gradient = useId();
  return (
    <svg viewBox="0 0 24 24" aria-hidden {...props}>
      <linearGradient id={gradient} x1="0" y1="1" x2="1" y2="0">
        {SUNSET.map(([offset, color]) => (
          <stop key={offset} offset={offset} stopColor={color} />
        ))}
      </linearGradient>
      <rect width="24" height="24" rx="6" fill={`url(#${gradient})`} />
      <g fill="none" stroke={MARK} strokeWidth="1.8">
        <rect x="5" y="5" width="14" height="14" rx="4.2" />
        <circle cx="12" cy="12" r="3.3" />
      </g>
      <circle cx="16" cy="8" r="1" fill={MARK} />
    </svg>
  );
}
