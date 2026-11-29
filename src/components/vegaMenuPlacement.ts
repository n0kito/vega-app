export type MenuRect = {x: number; y: number; width: number; height: number};
export type MenuInsets = {top?: number; bottom?: number};

export function placeVegaMenu(
  host: MenuRect,
  anchor: MenuRect,
  preferredWidth: number,
  preferredHeight: number,
  insets: MenuInsets,
) {
  const gap = 4;
  const margin = 8;
  const minY = (insets.top ?? 0) + margin;
  const maxY = host.height - (insets.bottom ?? 0) - margin;
  const x = anchor.x - host.x;
  const y = anchor.y - host.y;
  if (
    anchor.width <= 0 ||
    anchor.height <= 0 ||
    host.width <= margin * 2 ||
    x + anchor.width <= 0 ||
    x >= host.width ||
    y + anchor.height <= minY ||
    y >= maxY
  ) {
    return null;
  }

  const below = maxY - y - anchor.height - gap;
  const above = y - gap - minY;
  const opensAbove = below < preferredHeight && above > below;
  const maxHeight = Math.min(preferredHeight, opensAbove ? above : below);
  const width = Math.min(
    Math.max(preferredWidth, anchor.width),
    host.width - margin * 2,
  );
  const horizontal = {
    left: Math.min(
      Math.max(x + anchor.width - width, margin),
      host.width - width - margin,
    ),
    width,
  };
  if (maxHeight < 48) {
    const available = maxY - minY;
    return available >= 48
      ? {
          ...horizontal,
          top: minY,
          maxHeight: Math.min(available, preferredHeight),
        }
      : null;
  }
  return {
    ...horizontal,
    maxHeight,
    ...(opensAbove
      ? {bottom: host.height - y + gap}
      : {top: y + anchor.height + gap}),
  };
}
