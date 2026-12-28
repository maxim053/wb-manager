'use client';
import { useState, type ComponentProps } from 'react';

// Next Link handles basePath automatically; native image URLs do not.
export function assetUrl(src: string) {
  const base = (process.env.NEXT_PUBLIC_BASE_PATH || '').replace(/\/$/, '');
  if (
    !base ||
    !src.startsWith('/') ||
    src.startsWith('//') ||
    src === base ||
    src.startsWith(base + '/')
  )
    return src;
  return base + src;
}

export function AssetImage({
  src = '',
  alt,
  style,
  width,
  height,
  ...props
}: Omit<ComponentProps<'img'>, 'src'> & { src?: string }) {
  const resolved = assetUrl(src);
  const [failed, setFailed] = useState('');
  if (!src || failed === resolved)
    return (
      <span
        className="image-placeholder"
        role="img"
        aria-label={`${alt || 'Изображение'}: фото недоступно`}
        style={{ width, height, ...style }}
      >
        Фото недоступно
      </span>
    );
  return (
    <img
      {...props}
      src={resolved}
      alt={alt}
      width={width}
      height={height}
      style={style}
      onError={() => setFailed(resolved)}
    />
  );
}
