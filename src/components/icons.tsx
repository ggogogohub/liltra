"use client";

import { useId, type SVGProps } from "react";

type IconProps = SVGProps<SVGSVGElement> & { filled?: boolean };

/** Liltra app mark: a pearl open ring cradling a coral wave. Gradient ids are per-instance so hidden copies never starve visible ones. */
export function BrandMark({ className, title }: { className?: string; title?: string }) {
  const id = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const bg = `${id}bg`;
  const wave = `${id}wave`;
  const ring = `${id}ring`;
  return (
    <svg viewBox="0 0 40 40" className={className} role={title ? "img" : undefined} aria-label={title} aria-hidden={title ? undefined : true} focusable="false">
      <defs>
        <radialGradient id={bg} cx="28%" cy="18%" r="95%">
          <stop offset="0" stopColor="#2a2a35" />
          <stop offset="0.5" stopColor="#101016" />
          <stop offset="1" stopColor="#070709" />
        </radialGradient>
        <linearGradient id={wave} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#FFA36B" />
          <stop offset="0.55" stopColor="#FF6B4A" />
          <stop offset="1" stopColor="#FF437E" />
        </linearGradient>
        <linearGradient id={ring} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#FFFFFF" stopOpacity="0.96" />
          <stop offset="1" stopColor="#FFFFFF" stopOpacity="0.55" />
        </linearGradient>
      </defs>
      <rect width="40" height="40" rx="11" fill={`url(#${bg})`} />
      <rect x="0.5" y="0.5" width="39" height="39" rx="10.5" fill="none" stroke="#ffffff" strokeOpacity="0.12" />
      <g transform="scale(0.078125)">
        <path d="M 392 172 A 168 168 0 1 0 392 340" fill="none" stroke={`url(#${ring})`} strokeWidth="20" strokeLinecap="round" />
        <path d="M 150 272 C 186 194 232 194 264 256 C 296 318 342 318 376 240" fill="none" stroke={`url(#${wave})`} strokeWidth="46" strokeLinecap="round" />
        <circle cx="376" cy="240" r="15" fill="#FFF4EC" />
      </g>
    </svg>
  );
}

/** Three animated level bars used wherever a track is actively playing. */
export function Equalizer({ active = true, className }: { active?: boolean; className?: string }) {
  return (
    <span className={className ? `eq ${className}` : "eq"} data-on={active} aria-hidden="true">
      <i />
      <i />
      <i />
    </span>
  );
}

function Svg({ children, filled, ...rest }: IconProps & { children: React.ReactNode }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width="20"
      height="20"
      fill={filled ? "currentColor" : "none"}
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      {...rest}
    >
      {children}
    </svg>
  );
}

export const PlayIcon = (p: IconProps) => (
  <Svg {...p}>
    <path d="M8 5.5v13l11-6.5-11-6.5Z" fill="currentColor" stroke="none" />
  </Svg>
);

export const PauseIcon = (p: IconProps) => (
  <Svg {...p}>
    <rect x="6.5" y="5" width="4" height="14" rx="1" fill="currentColor" stroke="none" />
    <rect x="13.5" y="5" width="4" height="14" rx="1" fill="currentColor" stroke="none" />
  </Svg>
);

export const NextIcon = (p: IconProps) => (
  <Svg {...p}>
    <path d="M6 5.5v13l9-6.5-9-6.5Z" fill="currentColor" stroke="none" />
    <rect x="16.5" y="5.5" width="2" height="13" rx="1" fill="currentColor" stroke="none" />
  </Svg>
);

export const PrevIcon = (p: IconProps) => (
  <Svg {...p}>
    <path d="M18 5.5v13l-9-6.5 9-6.5Z" fill="currentColor" stroke="none" />
    <rect x="5.5" y="5.5" width="2" height="13" rx="1" fill="currentColor" stroke="none" />
  </Svg>
);

export const ShuffleIcon = (p: IconProps) => (
  <Svg {...p}>
    <path d="M3 7h3.5c4 0 7 10 11 10H21" />
    <path d="M3 17h3.5c1.6 0 3-1.6 4.3-3.6" />
    <path d="M13.6 9.6C14.8 8 16 7 17.5 7H21" />
    <path d="m18 4 3 3-3 3" />
    <path d="m18 14 3 3-3 3" />
  </Svg>
);

export const RepeatIcon = (p: IconProps) => (
  <Svg {...p}>
    <path d="M4 11V9a3 3 0 0 1 3-3h12" />
    <path d="m16 3 3 3-3 3" />
    <path d="M20 13v2a3 3 0 0 1-3 3H5" />
    <path d="m8 21-3-3 3-3" />
  </Svg>
);

export const HeartIcon = (p: IconProps) => (
  <Svg {...p}>
    <path d="M12 20s-7.5-4.6-7.5-10.2A4.3 4.3 0 0 1 12 7.3a4.3 4.3 0 0 1 7.5 2.5C19.5 15.4 12 20 12 20Z" />
  </Svg>
);

export const VideoIcon = (p: IconProps) => (
  <Svg {...p}>
    <rect x="3" y="6" width="13" height="12" rx="2.5" />
    <path d="m16 10.5 5-3v9l-5-3" />
  </Svg>
);

export const AudioIcon = (p: IconProps) => (
  <Svg {...p}>
    <path d="M4 10v4" />
    <path d="M8 6v12" />
    <path d="M12 9v6" />
    <path d="M16 4.5v15" />
    <path d="M20 10v4" />
  </Svg>
);

export const PipIcon = (p: IconProps) => (
  <Svg {...p}>
    <rect x="3" y="5" width="18" height="14" rx="2.5" />
    <rect x="12" y="11" width="6.5" height="5" rx="1" fill="currentColor" stroke="none" />
  </Svg>
);

export const LyricsIcon = (p: IconProps) => (
  <Svg {...p}>
    <path d="M4 6h16" />
    <path d="M4 11h11" />
    <path d="M4 16h7" />
    <path d="M15 17.5c0-2 1.4-3 3-3.4V8.5l3-.7v8.7a2.1 2.1 0 1 1-1.5-2" />
  </Svg>
);

export const CloseIcon = (p: IconProps) => (
  <Svg {...p}>
    <path d="m6 6 12 12M18 6 6 18" />
  </Svg>
);

export const ChevronDownIcon = (p: IconProps) => (
  <Svg {...p}>
    <path d="m6 9 6 6 6-6" />
  </Svg>
);

export const ChevronLeftIcon = (p: IconProps) => (
  <Svg {...p}>
    <path d="m14.5 6-6 6 6 6" />
  </Svg>
);

export const ChevronRightIcon = (p: IconProps) => (
  <Svg {...p}>
    <path d="m9.5 6 6 6-6 6" />
  </Svg>
);

export const HomeIcon = (p: IconProps) => (
  <Svg {...p}>
    <path d="M4 10.5 12 4l8 6.5V19a1 1 0 0 1-1 1h-4.5v-5.5h-5V20H5a1 1 0 0 1-1-1v-8.5Z" />
  </Svg>
);

export const SearchIcon = (p: IconProps) => (
  <Svg {...p}>
    <circle cx="11" cy="11" r="6.5" />
    <path d="m16 16 4.5 4.5" />
  </Svg>
);

export const LibraryIcon = (p: IconProps) => (
  <Svg {...p}>
    <path d="M5 4v16" />
    <path d="M10 4v16" />
    <rect x="14" y="4" width="5" height="16" rx="1.2" />
  </Svg>
);

export const ClockIcon = (p: IconProps) => (
  <Svg {...p}>
    <circle cx="12" cy="12" r="8.5" />
    <path d="M12 7.5V12l3 2" />
  </Svg>
);

export const RetryIcon = (p: IconProps) => (
  <Svg {...p}>
    <path d="M4.5 12a7.5 7.5 0 0 1 13-5.1L19.5 9" />
    <path d="M19.5 4.5V9H15" />
    <path d="M19.5 12a7.5 7.5 0 0 1-13 5.1L4.5 15" />
    <path d="M4.5 19.5V15H9" />
  </Svg>
);

export const Icons = {
  Play: PlayIcon,
  Pause: PauseIcon,
  Next: NextIcon,
  Prev: PrevIcon,
  Shuffle: ShuffleIcon,
  Repeat: RepeatIcon,
  Heart: HeartIcon,
  Video: VideoIcon,
  Audio: AudioIcon,
  Pip: PipIcon,
  Lyrics: LyricsIcon,
  Close: CloseIcon,
  ChevronDown: ChevronDownIcon,
  ChevronLeft: ChevronLeftIcon,
  ChevronRight: ChevronRightIcon,
  Home: HomeIcon,
  Search: SearchIcon,
  Library: LibraryIcon,
  Clock: ClockIcon,
  Retry: RetryIcon,
};
