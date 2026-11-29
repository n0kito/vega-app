export function firstTrailerUrl(
  trailers: readonly (string | undefined)[] | undefined,
): string | undefined {
  for (const candidate of trailers || []) {
    if (typeof candidate !== 'string') {
      continue;
    }
    const value = candidate.trim();
    if (/^[\w-]{11}$/.test(value)) {
      return `https://www.youtube.com/watch?v=${value}`;
    }
    const authority = /^https?:\/\/([^/?#]+)/i.exec(value)?.[1];
    if (!authority || /[@\s\\]/.test(authority)) {
      continue;
    }
    try {
      const url = new URL(value);
      if (url.hostname) {
        return url.href;
      }
    } catch {
      continue;
    }
  }
  return undefined;
}
