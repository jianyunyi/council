import React from 'react';

interface IconProps {
  className?: string;
}

export const DeepSeekIcon: React.FC<IconProps> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <path
      d="M4.5 14.5C4.5 9.8 8.2 6 13 6C16.2 6 18.9 7.6 20.2 10.1C18.5 9.4 16.5 9.6 15.1 10.8C13.7 12 13.3 13.9 13.8 15.6C11.9 15.3 10.2 16 9.1 17.4C6.4 17.2 4.5 16.1 4.5 14.5Z"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <path
      d="M15.5 6.3L18.5 4.2L17.8 7.6"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <circle cx="10.2" cy="11.2" r="1.1" fill="currentColor" />
  </svg>
);

export const GptIcon: React.FC<IconProps> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <path
      d="M12 3.2L15.6 5.3V9.5L12 11.6L8.4 9.5V5.3L12 3.2Z"
      stroke="currentColor"
      strokeWidth="1.65"
      strokeLinejoin="round"
    />
    <path
      d="M18.8 7.1L20.8 10.7L17.2 12.8L13.6 10.7V6.5"
      stroke="currentColor"
      strokeWidth="1.65"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <path
      d="M18.8 16.9L15.2 19L11.6 16.9V12.7L15.2 10.6L18.8 12.7V16.9Z"
      stroke="currentColor"
      strokeWidth="1.65"
      strokeLinejoin="round"
    />
    <path
      d="M5.2 16.9L3.2 13.3L6.8 11.2L10.4 13.3V17.5"
      stroke="currentColor"
      strokeWidth="1.65"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <path
      d="M5.2 7.1L8.8 5L12.4 7.1"
      stroke="currentColor"
      strokeWidth="1.65"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <path
      d="M8.8 19L12.4 20.8L15.6 19"
      stroke="currentColor"
      strokeWidth="1.65"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

export const ClaudeIcon: React.FC<IconProps> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <path
      d="M12 3V21M3 12H21M5.6 5.6L18.4 18.4M18.4 5.6L5.6 18.4"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
    />
    <circle cx="12" cy="12" r="2.6" fill="var(--surface-card)" stroke="currentColor" strokeWidth="1.6" />
  </svg>
);

export const KimiIcon: React.FC<IconProps> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <path
      d="M14.8 4.2C10.5 4.6 7.2 8.2 7.2 12.6C7.2 17.2 10.9 20.8 15.5 20.8C17.1 20.8 18.6 20.3 19.8 19.5C15.9 19.2 12.8 16 12.8 12C12.8 8.5 15.2 5.6 18.4 4.7C17.3 4.3 16.1 4.1 14.8 4.2Z"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <path
      d="M17.5 6.5L18.2 8.2L19.9 8.9L18.2 9.6L17.5 11.3L16.8 9.6L15.1 8.9L16.8 8.2L17.5 6.5Z"
      fill="currentColor"
    />
  </svg>
);

export const GeminiIcon: React.FC<IconProps> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <path
      d="M12 3C12.7 8.1 15.9 11.3 21 12C15.9 12.7 12.7 15.9 12 21C11.3 15.9 8.1 12.7 3 12C8.1 11.3 11.3 8.1 12 3Z"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinejoin="round"
    />
  </svg>
);

export const MagpieIcon: React.FC<IconProps> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <path
      d="M4 17L10.5 7.5L14.5 11L20 5.5L16.5 15.5L11 14L7.5 18.5L4 17Z"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <path
      d="M10.5 7.5L11 14"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
    />
  </svg>
);

interface BrandIconProps extends IconProps {
  monochrome?: boolean;
}

export const CouncilBrandIcon: React.FC<BrandIconProps> = ({
  className = 'w-5 h-5',
  monochrome = false,
}) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <g fill="currentColor">
      <path d="M8.2 4.1C12.2 2.0 17.2 3.1 19.8 7.0C16.0 5.3 11.8 5.6 8.6 8.3Z" />
      <path
        d="M8.2 4.1C12.2 2.0 17.2 3.1 19.8 7.0C16.0 5.3 11.8 5.6 8.6 8.3Z"
        transform="rotate(90 12 12)"
        fillOpacity={monochrome ? 1 : 0.78}
      />
      <path
        d="M8.2 4.1C12.2 2.0 17.2 3.1 19.8 7.0C16.0 5.3 11.8 5.6 8.6 8.3Z"
        transform="rotate(180 12 12)"
      />
      <path
        d="M8.2 4.1C12.2 2.0 17.2 3.1 19.8 7.0C16.0 5.3 11.8 5.6 8.6 8.3Z"
        transform="rotate(270 12 12)"
        fillOpacity={monochrome ? 1 : 0.78}
      />
    </g>
    <path
      d="M12 8.4L15.6 12L12 15.6L8.4 12Z"
      fill={monochrome ? 'currentColor' : '#00C29F'}
    />
    {!monochrome && (
      <path
        d="M12 10.1L13.9 12L12 13.9L10.1 12Z"
        fill="#A7F3D0"
        fillOpacity="0.9"
      />
    )}
  </svg>
);

export const ModelBadgeIcon: React.FC<{ modelKey: string; className?: string }> = ({
  modelKey,
  className = 'w-4 h-4',
}) => {
  const key = modelKey.toLowerCase();
  if (key.includes('deepseek')) return <DeepSeekIcon className={className} />;
  if (key.includes('gpt') || key.includes('o3')) return <GptIcon className={className} />;
  if (key.includes('claude')) return <ClaudeIcon className={className} />;
  if (key.includes('kimi')) return <KimiIcon className={className} />;
  if (key.includes('gemini')) return <GeminiIcon className={className} />;
  return <MagpieIcon className={className} />;
};
