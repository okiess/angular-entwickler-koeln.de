import { parseClipPolygon } from './clip-polygon.js';
import { coverCrop } from './cover-crop.js';

const MAX_PIXELS = 2_600_000;
const WORD_PATTERN = /[^\s-]+-*|-+/g;
const STRETCH_KEYWORDS = {
  '75%': 'condensed',
  '87.5%': 'semi-condensed',
  '100%': 'normal',
  '112.5%': 'semi-expanded',
  '125%': 'expanded',
};

/**
 * Redraws the visible part of the page onto a 2D canvas. The drone's lens uses that
 * canvas as the scenery behind it, which is why it bends the real page content.
 */
export class PagePainter {
  constructor(root) {
    this.root = root;
    this.canvas = document.createElement('canvas');
    this.context = this.canvas.getContext('2d', { alpha: false });
    this.items = [];
  }

  /** Reads all positions once; painting afterwards needs no layout work. */
  measure() {
    this.width = document.documentElement.clientWidth;
    this.height = window.innerHeight;
    const budget = Math.sqrt(MAX_PIXELS / (this.width * this.height));
    this.scale = Math.min(window.devicePixelRatio || 1, budget);
    this.canvas.width = Math.round(this.width * this.scale);
    this.canvas.height = Math.round(this.height * this.scale);
    this.pageColor = getComputedStyle(document.body).backgroundColor;
    this.items = [];
    this.collect(this.root);
  }

  collect(element) {
    const style = getComputedStyle(element);
    if (style.display === 'none' || element.matches('script, [data-no-refraction]')) return;

    this.collectBox(element, style);
    for (const child of element.childNodes) {
      if (child.nodeType === Node.ELEMENT_NODE) this.collect(child);
      if (child.nodeType === Node.TEXT_NODE) this.collectWords(child, element, style);
    }
  }

  collectBox(element, style) {
    const isImage = element instanceof HTMLImageElement;
    if (!isImage && style.backgroundColor === 'rgba(0, 0, 0, 0)') return;

    const rect = element.getBoundingClientRect();
    this.items.push({
      ...this.toDocumentBox(rect),
      element,
      color: isImage ? null : style.backgroundColor,
      image: isImage ? element : null,
      imagePosition: style.objectPosition.split(' ').map((value) => parseFloat(value) / 100),
      polygon: parseClipPolygon(style.clipPath, rect.width, rect.height),
    });
  }

  collectWords(node, element, style) {
    const range = document.createRange();
    const stretch = STRETCH_KEYWORDS[style.fontStretch] ?? 'normal';
    const font = `${style.fontWeight} ${stretch} ${style.fontSize} ${style.fontFamily}`;

    for (const match of node.data.matchAll(WORD_PATTERN)) {
      range.setStart(node, match.index);
      range.setEnd(node, match.index + match[0].length);
      const box = this.toDocumentBox(range.getBoundingClientRect());
      if (box.width > 0) this.items.push({ ...box, element, font, text: match[0] });
    }
  }

  toDocumentBox({ left, top, width, height }) {
    return { x: left + window.scrollX, y: top + window.scrollY, width, height };
  }

  paint(scrollY) {
    const { context } = this;
    context.setTransform(this.scale, 0, 0, this.scale, 0, 0);
    context.fillStyle = this.pageColor;
    context.fillRect(0, 0, this.width, this.height);
    context.translate(0, -scrollY);

    for (const item of this.items) {
      const isVisible = item.y < scrollY + this.height && item.y + item.height > scrollY;
      if (!isVisible) continue;
      if (item.text) this.paintWord(item);
      else this.paintBox(item);
    }
  }

  /** Background colour at a document position as [r, g, b] from 0 to 1. */
  colorAt(x, y) {
    const box = this.items.findLast((item) => item.color
      && x >= item.x && x <= item.x + item.width && y >= item.y && y <= item.y + item.height);
    const channels = (box?.color ?? this.pageColor).match(/[\d.]+/g).slice(0, 3);
    return channels.map((channel) => channel / 255);
  }

  paintBox({ x, y, width, height, element, image, imagePosition, polygon }) {
    const { context } = this;
    const path = new Path2D();
    if (polygon) {
      polygon.forEach(([px, py]) => path.lineTo(x + px, y + py));
      path.closePath();
    } else {
      path.rect(x, y, width, height);
    }

    if (image) {
      if (!image.complete || image.naturalWidth === 0) return;
      context.save();
      context.clip(path);
      const crop = coverCrop(
        image.naturalWidth, image.naturalHeight, width, height, ...imagePosition,
      );
      context.drawImage(image, ...crop, x, y, width, height);
      context.restore();
      return;
    }
    context.fillStyle = getComputedStyle(element).backgroundColor;
    context.fill(path);
  }

  paintWord({ x, y, width, height, element, font, text }) {
    const { context } = this;
    context.font = font;
    context.fillStyle = getComputedStyle(element).color;
    const metrics = context.measureText(text);
    const ascent = metrics.fontBoundingBoxAscent;
    const descent = metrics.fontBoundingBoxDescent;
    const baseline = y + (height - ascent - descent) / 2 + ascent;

    // Squeezing to the measured DOM width also covers letter-spacing in every browser.
    context.save();
    context.translate(x, baseline);
    context.scale(width / metrics.width, 1);
    context.fillText(text, 0, 0);
    context.restore();
  }
}
