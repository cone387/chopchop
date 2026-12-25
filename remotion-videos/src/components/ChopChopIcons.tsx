import React from 'react';

export const ChopChopLogoMark: React.FC<{
  size?: number;
  gradientId?: string;
}> = ({ size = 96, gradientId = 'cc-video-red' }) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    width={size}
    height={size}
    viewBox="0 0 64 64"
    fill="none"
  >
    <defs>
      <linearGradient id={gradientId} x1="6" y1="4" x2="58" y2="60" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stopColor="#EA1C24" />
        <stop offset="100%" stopColor="#C20C0C" />
      </linearGradient>
    </defs>
    <rect x="2" y="2" width="60" height="60" rx="15" fill={`url(#${gradientId})`} />
    <path d="M21 44L31 20" stroke="#FFFFFF" strokeWidth="6.5" strokeLinecap="round" />
    <path d="M33 44L43 20" stroke="#FFFFFF" strokeWidth="6.5" strokeLinecap="round" />
  </svg>
);

export type VideoIconName =
  | 'bell'
  | 'check'
  | 'clock'
  | 'repeat'
  | 'sparkle'
  | 'desktop'
  | 'phone'
  | 'globe'
  | 'calendar'
  | 'moon'
  | 'brain'
  | 'shield';

export const VideoIcon: React.FC<{
  name: VideoIconName;
  size?: number;
  color?: string;
  strokeWidth?: number;
}> = ({ name, size = 24, color = 'currentColor', strokeWidth = 2 }) => {
  const common = {
    width: size,
    height: size,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: color,
    strokeWidth,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
  };

  switch (name) {
    case 'bell':
      return (
        <svg {...common}>
          <path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9" />
          <path d="M13.73 21a2 2 0 0 1-3.46 0" />
        </svg>
      );
    case 'check':
      return (
        <svg {...common}>
          <path d="M5 13l4.5 4.5L19 7" />
        </svg>
      );
    case 'clock':
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="9" />
          <path d="M12 7v5l3 2" />
        </svg>
      );
    case 'repeat':
      return (
        <svg {...common}>
          <path d="M17 2l4 4-4 4" />
          <path d="M3 11v-1a4 4 0 0 1 4-4h14" />
          <path d="M7 22l-4-4 4-4" />
          <path d="M21 13v1a4 4 0 0 1-4 4H3" />
        </svg>
      );
    case 'sparkle':
      return (
        <svg {...common}>
          <path d="M12 3l1.9 5.6L19.5 10.5l-5.6 1.9L12 18l-1.9-5.6L4.5 10.5l5.6-1.9L12 3z" />
          <path d="M19 3v3M20.5 4.5h-3M5 17v3M6.5 18.5h-3" />
        </svg>
      );
    case 'desktop':
      return (
        <svg {...common}>
          <rect x="2.5" y="4" width="19" height="13" rx="2" />
          <path d="M8 21h8M12 17v4" />
        </svg>
      );
    case 'phone':
      return (
        <svg {...common}>
          <rect x="6" y="2.5" width="12" height="19" rx="2.5" />
          <path d="M11 18h2" />
        </svg>
      );
    case 'globe':
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="9" />
          <path d="M3 12h18" />
          <path d="M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18" />
        </svg>
      );
    case 'calendar':
      return (
        <svg {...common}>
          <rect x="3" y="4" width="18" height="17" rx="2.5" />
          <path d="M16 2v4M8 2v4M3 10h18" />
        </svg>
      );
    case 'moon':
      return (
        <svg {...common}>
          <path d="M20.5 14.5A8.5 8.5 0 1 1 9.5 3.5a7 7 0 0 0 11 11z" />
        </svg>
      );
    case 'brain':
      return (
        <svg {...common}>
          <path d="M9 4a3 3 0 0 0-3 3v1a3 3 0 0 0-2 5.2A3 3 0 0 0 6.5 18H9V4z" />
          <path d="M15 4a3 3 0 0 1 3 3v1a3 3 0 0 1 2 5.2A3 3 0 0 1 17.5 18H15V4z" />
          <path d="M9 11h6" />
        </svg>
      );
    case 'shield':
      return (
        <svg {...common}>
          <path d="M12 3l7 3v6c0 4.5-3 8.1-7 9.5-4-1.4-7-5-7-9.5V6l7-3z" />
          <path d="M9 12l2 2 4-4" />
        </svg>
      );
  }
};

export const PointerCursor: React.FC<{
  x: number;
  y: number;
  opacity: number;
  scale?: number;
}> = ({ x, y, opacity, scale = 1 }) => (
  <svg
    width={44}
    height={44}
    viewBox="0 0 24 24"
    style={{
      position: 'absolute',
      left: x,
      top: y,
      opacity,
      transform: `scale(${scale})`,
      transformOrigin: '4px 3px',
      filter: 'drop-shadow(0 6px 12px rgba(20,20,22,0.28))',
      pointerEvents: 'none',
    }}
  >
    <path
      d="M5 2.5 19.5 12.2l-6.1 1.1 3.2 6.4-2.7 1.3-3.2-6.5-4.3 4.2Z"
      fill="#FFFFFF"
      stroke="#141416"
      strokeWidth={1.6}
      strokeLinejoin="round"
    />
  </svg>
);

export const DotBackdrop: React.FC<{ accent?: string }> = ({
  accent = 'rgba(214, 40, 47, 0.10)',
}) => (
  <div
    style={{
      position: 'absolute',
      inset: 0,
      backgroundImage: `radial-gradient(circle at 50% 10%, ${accent}, transparent 60%), radial-gradient(rgba(20, 20, 22, 0.065) 1.5px, transparent 1.5px)`,
      backgroundSize: '100% 100%, 34px 34px',
      pointerEvents: 'none',
    }}
  />
);
