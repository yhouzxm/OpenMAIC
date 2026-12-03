/**
 * Image provider catalog: what each image provider offers (models, aspect
 * ratios, defaults), plus the sizing helpers built on it.
 *
 * Browser-safe: the settings UI and shared presets import this module, so it
 * holds plain data and pure functions only and never imports an adapter.
 * Generation and connectivity checks dispatch through the server-side
 * registry in lib/server/media/image-registry.ts.
 */

import type { ImageProviderConfig, ImageProviderId } from './types';
import { OPENROUTER_DEFAULT_BASE_URL } from './openrouter-defaults';

import { IMAGE_PROVIDERS } from './image-catalog';
export { IMAGE_PROVIDERS } from './image-catalog';

export function aspectRatioToDimensions(
  ratio: string,
  maxWidth = 1024,
): { width: number; height: number } {
  const [w, h] = ratio.split(':').map(Number);
  if (!w || !h) return { width: maxWidth, height: Math.round((maxWidth * 9) / 16) };
  return { width: maxWidth, height: Math.round((maxWidth * h) / w) };
}

/**
 * Scale a width/height pair up to a minimum pixel area while preserving the
 * aspect ratio, rounding both edges up to a multiple of 8 (common provider
 * alignment). A no-op for a non-positive floor or degenerate dimensions.
 */
export function applyMinPixelFloor(
  width: number,
  height: number,
  minPixels: number,
): { width: number; height: number } {
  if (!(minPixels > 0) || width <= 0 || height <= 0) return { width, height };
  const area = width * height;
  if (area >= minPixels) return { width, height };

  const scale = Math.sqrt(minPixels / area);
  return {
    width: Math.ceil((width * scale) / 8) * 8,
    height: Math.ceil((height * scale) / 8) * 8,
  };
}
