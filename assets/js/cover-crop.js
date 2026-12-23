/**
 * Source rectangle [x, y, width, height] that `object-fit: cover` shows.
 * `positionX` and `positionY` are the object-position as fractions.
 */
export const coverCrop = (imageWidth, imageHeight, boxWidth, boxHeight, positionX, positionY) => {
  const scale = Math.max(boxWidth / imageWidth, boxHeight / imageHeight);
  const width = boxWidth / scale;
  const height = boxHeight / scale;
  return [(imageWidth - width) * positionX, (imageHeight - height) * positionY, width, height];
};
