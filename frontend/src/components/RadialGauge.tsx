import React from "react";

interface RadialGaugeProps {
  value: number | null;
  min: number;
  max: number;
  displayValue: string;
  label: string;
  gradientColors: [string, string];
  icon: React.ReactNode;
  inactive?: boolean;
}

export function RadialGauge({
  value,
  min,
  max,
  displayValue,
  label,
  gradientColors,
  icon,
  inactive = false,
}: RadialGaugeProps) {
  const uid = React.useId().replace(/:/g, "");
  const size = 122;
  const strokeWidth = 9;
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const arcFraction = 250 / 360;
  const arcLength = circumference * arcFraction;

  const clampedRatio =
    value === null || inactive
      ? 0
      : Math.max(0, Math.min(1, (value - min) / Math.max(1e-6, max - min)));
  const dashOffset = arcLength * (1 - clampedRatio);

  return (
    <div className="flex flex-col items-center">
      <div className="relative" style={{ width: size, height: size }}>
        <svg
          width={size}
          height={size}
          viewBox={`0 0 ${size} ${size}`}
          className="overflow-visible"
        >
          <defs>
            <linearGradient
              id={`${uid}-grad`}
              x1="0%"
              y1="100%"
              x2="100%"
              y2="0%"
            >
              <stop offset="0%" stopColor={gradientColors[0]} />
              <stop offset="100%" stopColor={gradientColors[1]} />
            </linearGradient>
          </defs>
          {/* Track */}
          <circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            stroke="#E2ECF2"
            strokeWidth={strokeWidth}
            strokeLinecap="round"
            strokeDasharray={`${arcLength} ${circumference}`}
            transform={`rotate(145 ${size / 2} ${size / 2})`}
          />
          {/* Value Arc */}
          <circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            stroke={inactive || value === null ? "#CBD5E1" : `url(#${uid}-grad)`}
            strokeWidth={strokeWidth}
            strokeLinecap="round"
            strokeDasharray={`${arcLength} ${circumference}`}
            strokeDashoffset={dashOffset}
            transform={`rotate(145 ${size / 2} ${size / 2})`}
            style={{
              transition: "stroke-dashoffset 500ms cubic-bezier(0.22, 1, 0.36, 1)",
            }}
          />
        </svg>

        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center pt-1">
          <div className="mb-0.5 text-slate-600">{icon}</div>
          <div className="text-lg font-bold tracking-tight text-[#102A31]">
            {displayValue}
          </div>
          <div className="text-[11px] font-medium text-slate-500">{label}</div>
        </div>
      </div>
    </div>
  );
}
