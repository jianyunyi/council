import React from 'react';
import { UserRound } from 'lucide-react';
import { UserAccount } from '../types/settings';

interface UserAvatarProps {
  account: UserAccount | null;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  rounded?: 'full' | 'squircle';
  showStatusDot?: boolean;
  className?: string;
}

const SIZE_MAP = {
  xs: { box: 'w-5 h-5 text-[9px]', icon: 'w-3 h-3', dot: 'w-1.5 h-1.5' },
  sm: { box: 'w-7 h-7 text-[11px]', icon: 'w-3.5 h-3.5', dot: 'w-2 h-2' },
  md: { box: 'w-8 h-8 text-xs', icon: 'w-4 h-4', dot: 'w-2 h-2' },
  lg: { box: 'w-10 h-10 text-sm', icon: 'w-4.5 h-4.5', dot: 'w-2.5 h-2.5' },
} as const;

const USER_MESH_VARIANTS = ['av-user-1', 'av-user-2', 'av-user-3', 'av-user-4'] as const;

function pickUserMeshClass(account: UserAccount | null): string {
  if (!account) return 'av-user-guest';
  const seed = account.handle || account.name || account.email || 'lead';
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return USER_MESH_VARIANTS[hash % USER_MESH_VARIANTS.length];
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'U';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

export const UserAvatar: React.FC<UserAvatarProps> = ({
  account,
  size = 'md',
  rounded = 'squircle',
  showStatusDot = false,
  className = '',
}) => {
  const spec = SIZE_MAP[size];
  const radiusClass =
    rounded === 'full'
      ? 'rounded-full'
      : size === 'lg'
      ? 'rounded-xl'
      : size === 'xs'
      ? 'rounded-md'
      : 'rounded-[10px]';
  const meshClass = pickUserMeshClass(account);

  return (
    <span
      className={`relative inline-flex items-center justify-center shrink-0 font-semibold text-white tracking-tight av-mesh ${meshClass} ${spec.box} ${radiusClass} ${className}`}
    >
      {account ? (
        <span className="drop-shadow-[0_1px_2px_rgba(0,0,0,0.35)]">
          {getInitials(account.name)}
        </span>
      ) : (
        <UserRound className={`${spec.icon} text-white/90 drop-shadow-[0_1px_2px_rgba(0,0,0,0.35)]`} />
      )}

      {showStatusDot && (
        <span
          aria-hidden="true"
          className={`absolute -bottom-0.5 -right-0.5 ${spec.dot} rounded-full ring-2 ring-[var(--sidebar-surface)] ${
            account ? 'bg-[#34d17a]' : 'bg-zinc-400'
          }`}
        />
      )}
    </span>
  );
};
