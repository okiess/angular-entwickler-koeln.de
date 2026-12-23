const toPixels = (token, reference) =>
  token.endsWith('%') ? (parseFloat(token) / 100) * reference : parseFloat(token);

/**
 * Resolves a computed `clip-path: polygon(...)` to points inside a box.
 * Supports plain px and % coordinates; returns null for anything else.
 */
export const parseClipPolygon = (clipPath, width, height) => {
  const match = /^polygon\(([^()]+)\)$/.exec(clipPath);
  if (!match) return null;
  return match[1].split(',').map((pair) => {
    const [x, y] = pair.trim().split(/\s+/);
    return [toPixels(x, width), toPixels(y, height)];
  });
};
