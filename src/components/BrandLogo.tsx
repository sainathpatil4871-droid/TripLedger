import React from 'react';

interface BrandLogoProps {
  size?: number;
  className?: string;
}

export const BrandLogo: React.FC<BrandLogoProps> = ({
  size = 28,
  className = '',
}) => {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 512 512"
      fill="none"
      aria-hidden="true"
      className={`shrink-0 ${className}`}
    >
      <defs>
        <linearGradient
          id="tl-brand-bg"
          x1="32"
          y1="24"
          x2="480"
          y2="488"
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0%" stopColor="#0F766E" />
          <stop offset="55%" stopColor="#0D4F4E" />
          <stop offset="100%" stopColor="#091E24" />
        </linearGradient>
        <linearGradient
          id="tl-brand-mint"
          x1="220"
          y1="160"
          x2="380"
          y2="390"
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0%" stopColor="#99F6E4" />
          <stop offset="100%" stopColor="#5EEAD4" />
        </linearGradient>
      </defs>

      <rect width="512" height="512" rx="116" fill="url(#tl-brand-bg)" />
      <rect
        x="8"
        y="8"
        width="496"
        height="496"
        rx="108"
        stroke="#5EEAD4"
        strokeOpacity="0.25"
        strokeWidth="6"
      />

      {/* Top Compass Crown */}
      <circle cx="256" cy="96" r="18" stroke="#FFFFFF" strokeWidth="14" />
      <rect x="242" y="112" width="28" height="22" rx="6" fill="#FFFFFF" />

      {/* Open Compass Ring */}
      <path
        d="M228 402A138 138 0 1 1 394 268"
        stroke="#FFFFFF"
        strokeWidth="26"
        strokeLinecap="round"
      />

      {/* Cardinal Ticks */}
      <line
        x1="256"
        y1="150"
        x2="256"
        y2="174"
        stroke="#99F6E4"
        strokeWidth="14"
        strokeLinecap="round"
      />
      <line
        x1="140"
        y1="268"
        x2="164"
        y2="268"
        stroke="#99F6E4"
        strokeWidth="14"
        strokeLinecap="round"
      />

      {/* Compass Needle */}
      <polygon points="332,190 220,248 258,286" fill="url(#tl-brand-mint)" />
      <polygon points="184,344 220,248 258,286" fill="#FFFFFF" />
      <circle cx="248" cy="276" r="12" fill="#0B2E31" />

      {/* Integrated Ledger Shield Corner */}
      <path
        d="M254 276H376C391.464 276 404 288.536 404 304V362C404 398 370 422 329 422C288 422 254 398 254 362V276Z"
        fill="#091E24"
        stroke="url(#tl-brand-mint)"
        strokeWidth="22"
        strokeLinejoin="round"
      />
      <line
        x1="292"
        y1="318"
        x2="366"
        y2="318"
        stroke="#FFFFFF"
        strokeWidth="16"
        strokeLinecap="round"
      />
      <line
        x1="292"
        y1="352"
        x2="350"
        y2="352"
        stroke="#5EEAD4"
        strokeWidth="16"
        strokeLinecap="round"
      />
      <line
        x1="292"
        y1="384"
        x2="328"
        y2="384"
        stroke="#99F6E4"
        strokeOpacity="0.8"
        strokeWidth="14"
        strokeLinecap="round"
      />
    </svg>
  );
};
