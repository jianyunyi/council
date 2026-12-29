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
      strokeWidth="1.85"
      strokeLinecap="round"
    />
    <circle cx="12" cy="12" r="2.6" fill="currentColor" fillOpacity="0.22" stroke="currentColor" strokeWidth="1.6" />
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

export const QwenIcon: React.FC<IconProps> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <circle cx="11.5" cy="11.5" r="6.5" stroke="currentColor" strokeWidth="1.8" />
    <path
      d="M14 14L19.5 19.5M11.5 8V11.5H15"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

export const GlmIcon: React.FC<IconProps> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <path
      d="M5.5 6.5H18.5L6 17.5H18.5"
      stroke="currentColor"
      strokeWidth="1.85"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <circle cx="18.5" cy="6.5" r="1.4" fill="currentColor" />
    <circle cx="5.5" cy="17.5" r="1.4" fill="currentColor" />
  </svg>
);

export const GrokIcon: React.FC<IconProps> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <circle cx="12" cy="12" r="7.5" stroke="currentColor" strokeWidth="1.75" />
    <path
      d="M6.5 18.5L17.5 5.5"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
    />
  </svg>
);

export const OllamaIcon: React.FC<IconProps> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <path
      d="M7.5 8.5V5.2C7.5 4.4 8.4 4 9 4.5L10.8 6H13.2L15 4.5C15.6 4 16.5 4.4 16.5 5.2V8.5C17.8 9.7 18.5 11.4 18.5 13.4C18.5 17 15.8 19.5 12 19.5C8.2 19.5 5.5 17 5.5 13.4C5.5 11.4 6.2 9.7 7.5 8.5Z"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinejoin="round"
    />
    <circle cx="9.8" cy="11.8" r="1" fill="currentColor" />
    <circle cx="14.2" cy="11.8" r="1" fill="currentColor" />
    <path
      d="M10.4 15C11 15.6 13 15.6 13.6 15"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
    />
  </svg>
);

export const ModelRouteIcon: React.FC<IconProps> = ({ className = 'w-4 h-4' }) => (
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
  animated?: boolean;
}

export const CouncilBrandIcon: React.FC<BrandIconProps> = ({
  className = 'w-5 h-5',
  monochrome = false,
  animated = true,
}) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    className={`${className} ${animated && !monochrome ? 'council-logo-animated' : ''}`}
    aria-hidden="true"
  >
    <g
      fill="currentColor"
      className="council-logo-blades"
      style={{ transformOrigin: '12px 12px' }}
    >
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
    <g
      className="council-logo-core"
      style={{ transformOrigin: '12px 12px' }}
    >
      <path
        d="M12 8.4L15.6 12L12 15.6L8.4 12Z"
        fill={monochrome ? 'currentColor' : '#00C29F'}
      />
      {!monochrome && (
        <path
          d="M12 10.1L13.9 12L12 13.9L10.1 12Z"
          fill="#A7F3D0"
          fillOpacity="0.92"
        />
      )}
    </g>
  </svg>
);

export function getProviderMeshClass(modelKey: string): string {
  const key = modelKey.toLowerCase();
  if (key.includes('deepseek')) return 'av-mesh av-deepseek';
  if (key.includes('gpt') || key.includes('o3') || key.includes('openai')) return 'av-mesh av-gpt';
  if (key.includes('claude') || key.includes('anthropic')) return 'av-mesh av-claude';
  if (key.includes('kimi') || key.includes('moonshot')) return 'av-mesh av-kimi';
  if (key.includes('gemini') || key.includes('google')) return 'av-mesh av-gemini';
  if (key.includes('qwen') || key.includes('alibaba')) return 'av-mesh av-qwen';
  if (key.includes('glm') || key.includes('zhipu') || key.includes('codegeex')) return 'av-mesh av-glm';
  if (key.includes('grok') || key.includes('xai')) return 'av-mesh av-grok';
  if (key.includes('ollama') || key.includes('llama') || key.includes('local')) return 'av-mesh av-ollama';
  return 'av-mesh av-user-1';
}

export const ModelBadgeIcon: React.FC<{ modelKey: string; className?: string }> = ({
  modelKey,
  className = 'w-4 h-4',
}) => {
  const key = modelKey.toLowerCase();
  if (key.includes('deepseek')) return <DeepSeekIcon className={className} />;
  if (key.includes('gpt') || key.includes('o3') || key.includes('openai')) return <GptIcon className={className} />;
  if (key.includes('claude') || key.includes('anthropic')) return <ClaudeIcon className={className} />;
  if (key.includes('kimi') || key.includes('moonshot')) return <KimiIcon className={className} />;
  if (key.includes('gemini') || key.includes('google')) return <GeminiIcon className={className} />;
  if (key.includes('qwen') || key.includes('alibaba')) return <QwenIcon className={className} />;
  if (key.includes('glm') || key.includes('zhipu') || key.includes('codegeex')) return <GlmIcon className={className} />;
  if (key.includes('grok') || key.includes('xai')) return <GrokIcon className={className} />;
  if (key.includes('ollama') || key.includes('llama') || key.includes('local')) return <OllamaIcon className={className} />;
  return <ModelRouteIcon className={className} />;
};
