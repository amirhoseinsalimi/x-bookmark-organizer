import { useEffect, useState } from 'react';
import { sanitizeXMediaUrl } from '@xbm/shared';
import { cn } from './cn.ts';

export type UserAvatarSize = 'sm' | 'md' | 'lg';

export interface UserAvatarProps {
  avatarUrl?: string | undefined;
  displayName: string;
  username: string;
  privacyMode: boolean;
  size?: UserAvatarSize;
  fallbackChar?: string;
}

const SIZE_CLASSES: Record<UserAvatarSize, string> = {
  sm: 'h-5 w-5 text-[10px]',
  md: 'h-9 w-9 text-xs',
  lg: 'h-10 w-10 text-sm',
};

function computeInitials(displayName: string, username: string, fallbackChar: string): string {
  const source = (displayName || username || fallbackChar).trim();
  const parts = source.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    const first = [...(parts[0] ?? '')][0] ?? '';
    const second = [...(parts[1] ?? '')][0] ?? '';
    return `${first}${second}`.toUpperCase();
  }
  return ([...source][0] ?? fallbackChar).toUpperCase();
}

/**
 * Circular X profile picture with Privacy Mode gating, strict X CDN allowlist validation,
 * referrerPolicy="no-referrer", and automatic monogram fallback on missing/broken avatars.
 */
export function UserAvatar({
  avatarUrl,
  displayName,
  username,
  privacyMode,
  size = 'lg',
  fallbackChar = '?',
}: UserAvatarProps) {
  const safeAvatarUrl = avatarUrl ? sanitizeXMediaUrl(avatarUrl) : null;
  const [loadFailed, setLoadFailed] = useState(false);

  useEffect(() => {
    setLoadFailed(false);
  }, [safeAvatarUrl]);

  const showImage = !privacyMode && Boolean(safeAvatarUrl) && !loadFailed;
  const initials = computeInitials(displayName, username, fallbackChar);

  return (
    <span
      aria-hidden="true"
      className={cn(
        'inline-flex shrink-0 select-none items-center justify-center overflow-hidden rounded-full border border-[var(--x-border)] bg-[var(--x-avatar-bg)] font-bold text-[var(--x-avatar-text)]',
        SIZE_CLASSES[size],
      )}
    >
      {showImage && safeAvatarUrl ? (
        <img
          src={safeAvatarUrl}
          alt=""
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          onError={() => setLoadFailed(true)}
          className="h-full w-full object-cover"
        />
      ) : (
        initials
      )}
    </span>
  );
}
