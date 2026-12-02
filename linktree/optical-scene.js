// The rendered wall and the lenses share this image so refraction tracks the
// actual wallpaper on every browser, including when someone uploads a photo.
const images = {
  pearl: { url: '/linktree/pearl.webp', base: '#f3e9f3' },
  tidal: { url: '/linktree/tidal.webp', base: '#203d53' },
};
const palettes = {
  matcha: {
    base: [152, [[0, '#f7f8e9'], [1, '#c6dbc4']]],
    blooms: [[.95, .68, [[0, '#aac399'], [.37, '#e1efc9'], [.63, '#e1efc900']]]],
  },
  glacier: {
    base: [145, [[0, '#f4fdff'], [.62, '#d6e4fd'], [1, '#f0f2fc']]],
    blooms: [[.82, .82, [[0, '#a1caee'], [.56, '#a1caee00']]]],
  },
  orchid: {
    base: [145, [[0, '#fbf3fe'], [.6, '#edddf5'], [1, '#ffcfe3']]],
    blooms: [[.82, .82, [[0, '#dca5e6'], [.58, '#dca5e600']]]],
  },
  dusk: {
    base: [156, [[0, '#fff8ec'], [.57, '#fce4de'], [1, '#edcce2']]],
    blooms: [[.2, .8, [[0, '#f0b5ac'], [.62, '#f0b5ac00']]]],
  },
  prism: {
    base: [148, [[0, '#f8f5ff'], [1, '#c9cff1']]],
    blooms: [
      [.04, .7, [[0, '#efbbd9'], [.56, '#efbbd900']]],
      [.9, .91, [[0, '#b3e8e5'], [.56, '#b3e8e500']]],
    ],
  },
  ember: {
    base: [160, [[0, '#261820'], [.64, '#542b40'], [1, '#6d3941']]],
    blooms: [[.87, .91, [[0, '#c36a42'], [.59, '#c36a4200']]]],
  },
  moon: {
    base: [153, [[0, '#111a35'], [.59, '#232943'], [1, '#333d69']]],
    blooms: [[.88, .72, [[0, '#5260a0'], [.59, '#5260a000']]]],
  },
};

const themeImages = new Map();
let currentUpload;

async function fetchImage(src) {
  const image = new Image();
  image.src = src;
  try {
    await image.decode();
    return image;
  } catch {
    return null;
  }
}

function getThemeImage(src) {
  if (!themeImages.has(src)) {
    themeImages.set(src, fetchImage(src).then(image => {
      if (!image) themeImages.delete(src);
      return image;
    }));
  }
  return themeImages.get(src);
}

function getUpload(src) {
  if (currentUpload?.src !== src) currentUpload = { src, image: fetchImage(src) };
  return currentUpload.image;
}

function cover(ctx, image, width, height) {
  const ratio = Math.max(width / image.naturalWidth, height / image.naturalHeight);
  const drawnWidth = image.naturalWidth * ratio;
  const drawnHeight = image.naturalHeight * ratio;
  ctx.drawImage(image, (width - drawnWidth) / 2, (height - drawnHeight) / 2, drawnWidth, drawnHeight);
}

function addStops(gradient, stops) {
  for (const [offset, color] of stops) gradient.addColorStop(offset, color);
  return gradient;
}

function paintLinear(ctx, width, height, angle, stops) {
  const dx = Math.sin(angle * Math.PI / 180);
  const dy = -Math.cos(angle * Math.PI / 180);
  const extent = Math.abs(dx) * width / 2 + Math.abs(dy) * height / 2;
  const gradient = ctx.createLinearGradient(
    width / 2 - dx * extent, height / 2 - dy * extent,
    width / 2 + dx * extent, height / 2 + dy * extent,
  );
  ctx.fillStyle = addStops(gradient, stops);
  ctx.fillRect(0, 0, width, height);
}

function paintBloom(ctx, width, height, [x, y, stops]) {
  // Canvas radial gradients are circular. The scaled local coordinates
  // produce the same farthest-corner ellipse as the CSS theme swatches.
  const cx = width * x;
  const cy = height * y;
  const rx = Math.SQRT2 * Math.max(cx, width - cx);
  const ry = Math.SQRT2 * Math.max(cy, height - cy);
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(rx, ry);
  ctx.fillStyle = addStops(ctx.createRadialGradient(0, 0, 0, 0, 0, 1), stops);
  ctx.fillRect(-cx / rx, -cy / ry, width / rx, height / ry);
  ctx.restore();
}

function paintMonogram(ctx, width, height, studio, dark) {
  // Leave a quiet center for profile copy while keeping enough detail near
  // the shoulders to see each letter bend at a rounded edge.
  if (dark) {
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, width, height);
  } else {
    paintLinear(ctx, width, height, 155, [[0, '#fcfaf5'], [.56, '#f3f0e9'], [1, '#e7e2d8']]);
  }
  ctx.font = '500 12px system-ui';
  ctx.fillStyle = dark ? '#888' : '#4d4a46';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const tileWidth = 109;
  const rowHeight = 36.5;
  const tilt = -23 * Math.PI / 180;
  const quietWidth = Math.min(.38 * width, 266);
  const quietHeight = .52 * height;
  for (let row = -1; row <= Math.ceil(height / rowHeight) + 1; row++) {
    const y = rowHeight * row + (height % rowHeight) / 2;
    const offsetX = (width % tileWidth) / 2 + (row % 2) * tileWidth / 2;
    for (let col = -1; col <= Math.ceil(width / tileWidth) + 1; col++) {
      const x = col * tileWidth + offsetX;
      const fromCenter = Math.hypot((x - .5 * width) / quietWidth, (y - .42 * height) / quietHeight);
      const fade = Math.max(0, Math.min(1, (fromCenter - .55) / .57));
      ctx.save();
      ctx.globalAlpha = studio ? .018 + (y < 100 ? .19 : .08) * fade * fade * (3 - 2 * fade) : .045 + .32 * fade * fade * (3 - 2 * fade);
      ctx.translate(x, y);
      ctx.rotate(tilt);
      ctx.fillText('taithai.app', 0, 0);
      ctx.restore();
    }
  }
}

/**
 * Rasterize only the visible wall. Measurements and image cover use CSS
 * pixels. The returned raster can be scaled down on very large displays.
 */
export async function createOpticalScene({ theme, background, dark, overlay, width, height, scale }) {
  if (![width, height, scale].every(value => Number.isFinite(value) && value > 0)) return null;
  const resolution = Math.min(scale, 2, 4096 / width, 4096 / height, Math.sqrt(5_000_000 / (width * height)));
  const raster = document.createElement('canvas');
  raster.width = Math.max(1, Math.floor(width * resolution));
  raster.height = Math.max(1, Math.floor(height * resolution));
  const ctx = raster.getContext('2d', { alpha: false });
  if (!ctx) return null;
  ctx.setTransform(raster.width / width, 0, 0, raster.height / height, 0, 0);

  const themedImage = Object.hasOwn(images, theme) ? images[theme] : null;
  const palette = Object.hasOwn(palettes, theme) ? palettes[theme] : null;
  const hasUpload = typeof background === 'string' && /^data:image\/(?:jpeg|webp|png);base64,[A-Za-z0-9+/]+={0,2}$/.test(background);
  if (!hasUpload) currentUpload = null;
  const upload = hasUpload ? await getUpload(background) : null;
  if (palette) {
    paintLinear(ctx, width, height, ...palette.base);
    for (const bloom of palette.blooms) paintBloom(ctx, width, height, bloom);
  } else if (themedImage || upload) {
    ctx.fillStyle = themedImage?.base ?? '#eeeae3';
    ctx.fillRect(0, 0, width, height);
  } else {
    paintMonogram(ctx, width, height, theme === 'studio', dark);
  }

  const image = upload || (themedImage ? await getThemeImage(themedImage.url) : null);
  if (image) cover(ctx, image, width, height);
  ctx.globalAlpha = Number.isFinite(overlay) ? Math.max(0, Math.min(1, overlay)) : 0;
  ctx.fillStyle = dark ? '#0f1217' : '#f7f4ef';
  ctx.fillRect(0, 0, width, height);
  return raster;
}
