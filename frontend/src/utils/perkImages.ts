import { compressSkillImage } from './compressSkillImage';

const API_BASE = import.meta.env.VITE_API_URL || 'http://localhost:5000/api';

/** Public, cache-busted URL for a partner logo or event banner (null when none uploaded). */
export const perkImageUrl = (
  kind: 'partners' | 'events',
  id: number | null | undefined,
  version: number | string | null | undefined
): string | null => (id && version ? `${API_BASE}/perks/images/${kind}/${id}?v=${version}` : null);

/** Logos fill the top of offer cards, so keep enough resolution to stay sharp. */
export const compressLogo = (file: File) => compressSkillImage(file, { maxDimension: 600, maxBytes: 200 * 1024 });

/** Event banners are shown wide across a card. */
export const compressBanner = (file: File) => compressSkillImage(file, { maxDimension: 1280, maxBytes: 400 * 1024 });
