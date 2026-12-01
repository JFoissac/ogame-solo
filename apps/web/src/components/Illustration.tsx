import type { JSX } from 'react';

export function Illustration({
  src,
  alt,
  size = 'card',
  className = '',
}: {
  src: string;
  alt: string;
  size?: 'icon' | 'thumb' | 'card' | 'banner';
  className?: string;
}): JSX.Element {
  return (
    <img
      className={`illustration illustration--${size} ${className}`.trim()}
      src={src}
      alt={alt}
      loading={size === 'banner' || size === 'thumb' ? 'eager' : 'lazy'}
      decoding="async"
    />
  );
}
