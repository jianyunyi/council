import React from 'react';

interface AvatarOrbProps {
  type: 'human' | 'agent' | 'group';
  name: string;
  avatar?: string;
  ownerPin?: string;
  size?: number;
  presence?: 'online' | 'idle' | 'offline' | 'busy';
}

export const AvatarOrb: React.FC<AvatarOrbProps> = ({
  type,
  name,
  avatar = '1',
  ownerPin,
  size = 38,
  presence,
}) => {
  const initial = (name || '?').trim().slice(0, 1).toUpperCase();
  const radius = type === 'agent' ? Math.max(9, Math.round(size * 0.34)) : 999;

  return (
    <div className="relative shrink-0 inline-flex" style={{ width: size, height: size }}>
      <div
        data-av={avatar || '1'}
        style={{
          width: size,
          height: size,
          borderRadius: radius,
          fontSize: Math.max(11, Math.round(size * 0.36)),
        }}
        className="grid place-items-center font-semibold select-none"
      >
        {initial}
      </div>
      {type === 'agent' && (
        <span
          title={ownerPin ? `主人：${ownerPin}` : 'Agent'}
          className="absolute -right-0.5 -bottom-0.5 w-4 h-4 rounded-full bg-[#18181B] text-white border-2 border-[var(--surface)] grid place-items-center text-[8.5px] font-bold leading-none"
        >
          {(ownerPin || 'A').slice(0, 1)}
        </span>
      )}
      {type === 'agent' && presence && (
        <span
          className={`absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full border-2 border-[var(--surface)] ${
            presence === 'online'
              ? 'bg-[var(--green)]'
              : presence === 'busy'
                ? 'bg-[var(--amber)]'
                : 'bg-[var(--muted)]'
          }`}
        />
      )}
    </div>
  );
};
