import React from 'react';

interface BrandLogoProps {
  compact?: boolean;
  size?: 'sm' | 'md' | 'lg';
}

export const BrandLogo: React.FC<BrandLogoProps> = ({ compact = false, size = 'md' }) => {
  const iconSize = size === 'lg' ? 32 : size === 'sm' ? 22 : 26;
  const textClass =
    size === 'lg'
      ? 'text-xl tracking-[0.2em]'
      : size === 'sm'
        ? 'text-xs tracking-[0.18em]'
        : 'text-sm tracking-[0.2em]';

  return (
    <div className="inline-flex items-center gap-3 shrink-0 select-none">
      <svg
        width={iconSize}
        height={iconSize}
        viewBox="0 0 32 32"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
        className="shrink-0"
      >
        {/* Minimal architectural shield */}
        <path
          d="M16 2.5L27.5 6.8V15.4C27.5 22.3 22.6 27.6 16 29.5C9.4 27.6 4.5 22.3 4.5 15.4V6.8L16 2.5Z"
          stroke="#C6A66A"
          strokeWidth="1.5"
          fill="#181916"
        />
        {/* Inner precision chevron V representing VALUEGUARDS */}
        <path
          d="M10.5 11.2L16 21.2L21.5 11.2"
          stroke="#D8C69E"
          strokeWidth="1.6"
          strokeLinecap="square"
          strokeLinejoin="miter"
        />
        {/* Subtle horizontal guard bar */}
        <path
          d="M13.2 11.2H18.8"
          stroke="#C6A66A"
          strokeWidth="1.2"
          strokeLinecap="square"
        />
      </svg>
      {!compact && (
        <span
          className={`font-semibold text-[#F3F0E8] whitespace-nowrap leading-none ${textClass}`}
          style={{ fontFamily: 'var(--font-sans)' }}
        >
          VALUEGUARDS
        </span>
      )}
    </div>
  );
};
