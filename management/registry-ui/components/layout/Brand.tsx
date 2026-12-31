import React from 'react';
import Link from 'next/link';
import { cn } from '@/lib/utils';
import { HiveMark } from '@/components/layout/HiveMark';

const SIZES = {
  sm: {
    tile: 'size-8 rounded-xl',
    glyph: 'size-4',
    text: 'text-base',
    gap: 'gap-2',
  },
  md: {
    tile: 'h-9 w-9 rounded-2xl',
    glyph: 'h-[18px] w-[18px]',
    text: 'text-base',
    gap: 'gap-2.5',
  },
  lg: {
    tile: 'h-12 w-12 rounded-2xl',
    glyph: 'h-6 w-6',
    text: 'text-2xl',
    gap: 'gap-3',
  },
} as const;

export function Brand({
  href,
  label,
  size = 'md',
  className,
  onClick,
}: {
  href: string;
  label: string;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
  onClick?: () => void;
}) {
  const s = SIZES[size];
  return (
    <Link
      href={href}
      onClick={onClick}
      className={cn(
        'flex shrink-0 items-center rounded-full py-1.5 pl-1.5 pr-3',
        s.gap,
        className,
      )}
    >
      <span
        className={cn(
          'flex shrink-0 items-center justify-center bg-md-primary text-md-on-primary elevation-1',
          s.tile,
        )}
      >
        <HiveMark className={s.glyph} />
      </span>
      <span
        className={cn(
          'font-display font-600 tracking-tight text-foreground',
          s.text,
        )}
      >
        {label}
      </span>
    </Link>
  );
}
