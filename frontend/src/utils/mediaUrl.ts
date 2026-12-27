// Uploaded files (profile pictures) are served by the backend, never by the SPA host.
const API_BASE_URL = import.meta.env.VITE_API_URL || 'http://localhost:5000/api';

const getApiOrigin = (): string => {
  try {
    return new URL(API_BASE_URL).origin;
  } catch {
    return API_BASE_URL.replace(/\/api\/?$/, '');
  }
};

const API_ORIGIN = getApiOrigin();

/**
 * Turns a stored profile picture value into a URL the browser can actually load.
 *
 * The API returns either a Cloudinary URL, an absolute backend URL, or a path
 * like "/uploads/profile-pictures/123-456.png". Upload paths must be pointed at
 * the API host: on the SPA host (Vercel) they answer with index.html, so the
 * browser renders a broken image instead of the picture.
 */
export const resolveMediaUrl = (url?: string | null): string | undefined => {
  if (!url) return undefined;

  const trimmed = url.trim();
  if (!trimmed) return undefined;

  // Already in-browser data
  if (/^(data|blob):/i.test(trimmed)) return trimmed;

  // Relative upload path -> backend origin
  if (trimmed.startsWith('/')) return `${API_ORIGIN}${trimmed}`;

  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const parsed = new URL(trimmed);
      // Re-point upload paths at the configured API host. This also repairs
      // stale deployment hosts and http:// URLs that would be blocked as
      // mixed content on an https page.
      if (parsed.pathname.startsWith('/uploads/')) {
        return `${API_ORIGIN}${parsed.pathname}`;
      }
    } catch {
      return trimmed;
    }
    return trimmed;
  }

  return trimmed;
};

export default resolveMediaUrl;
