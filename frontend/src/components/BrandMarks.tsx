import React from "react";

export function AirSenseLeafLogo({
  size = 40,
  className = "",
}: {
  size?: number;
  className?: string;
}) {
  const uid = React.useId().replace(/:/g, "");
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <defs>
        <radialGradient id={`${uid}-glow`} cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#34D399" stopOpacity="0.45" />
          <stop offset="100%" stopColor="#34D399" stopOpacity="0" />
        </radialGradient>
        <linearGradient
          id={`${uid}-leaf`}
          x1="14"
          y1="10"
          x2="52"
          y2="54"
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0%" stopColor="#6EE7B7" />
          <stop offset="52%" stopColor="#22C55E" />
          <stop offset="100%" stopColor="#0D9488" />
        </linearGradient>
      </defs>
      <circle cx="32" cy="32" r="30" fill={`url(#${uid}-glow)`} />
      <path
        d="M50 13C31 13 15 24.5 14 44.5C14 46.5 15.2 48.2 17.2 48.5C36.8 50.2 50 36.4 50 13Z"
        fill={`url(#${uid}-leaf)`}
      />
      <path
        d="M15 49C22.5 39.5 32.5 29.5 46 18"
        stroke="#ECFDF5"
        strokeWidth="2.4"
        strokeLinecap="round"
      />
      <path
        d="M28 36C27 30.5 28.5 26 32.5 23"
        stroke="#ECFDF5"
        strokeOpacity="0.7"
        strokeWidth="1.8"
        strokeLinecap="round"
      />
      <path
        d="M34.5 30.5C39.5 31 43 29.2 45.5 26"
        stroke="#ECFDF5"
        strokeOpacity="0.7"
        strokeWidth="1.8"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function HeroEcoBackdrop({ className = "" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 360 200"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <g opacity="0.22" fill="white">
        <rect x="170" y="54" width="24" height="126" rx="4" />
        <rect x="200" y="34" width="30" height="146" rx="5" />
        <rect x="236" y="64" width="22" height="116" rx="4" />
        <rect x="266" y="44" width="28" height="136" rx="5" />
        <rect x="300" y="72" width="24" height="108" rx="4" />
      </g>
      <path
        d="M110 200C148 156 196 140 245 148C292 156 326 132 360 112V200H110Z"
        fill="white"
        fillOpacity="0.14"
      />
      <path
        d="M168 200C205 170 250 164 295 172C322 177 342 166 360 154V200H168Z"
        fill="white"
        fillOpacity="0.18"
      />
      <circle cx="290" cy="46" r="36" fill="white" fillOpacity="0.1" />
    </svg>
  );
}

export function AiCoreEmblem({ size = 56 }: { size?: number }) {
  const uid = React.useId().replace(/:/g, "");
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={`${uid}-core`} x1="10" y1="8" x2="54" y2="56" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#818CF8" />
          <stop offset="55%" stopColor="#6366F1" />
          <stop offset="100%" stopColor="#14B8A6" />
        </linearGradient>
      </defs>
      <rect x="12" y="14" width="40" height="36" rx="14" fill={`url(#${uid}-core)`} />
      <rect x="19" y="23" width="26" height="16" rx="8" fill="#0B1F24" />
      <circle cx="27" cy="31" r="3" fill="#34D399" />
      <circle cx="37" cy="31" r="3" fill="#38BDF8" />
      <path d="M32 6V14" stroke="#6366F1" strokeWidth="2.5" strokeLinecap="round" />
      <circle cx="32" cy="6" r="3" fill="#22D3EE" />
      <path d="M8 32H12M52 32H56" stroke="#818CF8" strokeWidth="2.5" strokeLinecap="round" />
    </svg>
  );
}
