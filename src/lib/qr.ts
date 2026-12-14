import QRCode from 'qrcode';

export async function generateQrDataUrl(url: string): Promise<string> {
  return QRCode.toDataURL(url, {
    errorCorrectionLevel: 'H',
    margin: 2,
    width: 512,
    color: {
      dark: '#141416',
      light: '#FAF7F2',
    },
  });
}

export async function generateQrSvgString(url: string): Promise<string> {
  return QRCode.toString(url, {
    type: 'svg',
    errorCorrectionLevel: 'H',
    margin: 2,
    color: {
      dark: '#141416',
      light: '#FAF7F2',
    },
  });
}

export function buildTableMenuUrl(rawToken: string): string {
  const base =
    (typeof window !== 'undefined' ? window.location.origin : undefined) ||
    (import.meta.env.VITE_APP_URL as string | undefined)?.replace(/\/$/, '') ||
    'https://localhost:5173';
  const appPath = (import.meta.env.BASE_URL as string | undefined) ?? '/';
  const normalizedAppPath = appPath === '/' ? '' : `/${appPath.split('/').filter(Boolean).join('/')}`;
  return `${base}${normalizedAppPath}/m/${encodeURIComponent(rawToken)}`;
}

export function extractTableQrToken(value: string): string | null {
  const scannedValue = value.trim();
  let token = scannedValue;

  try {
    const url = new URL(scannedValue);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
    const match = url.pathname.match(/\/m\/([^/]+)\/?$/);
    if (!match) return null;
    token = decodeURIComponent(match[1]);
  } catch {
    // QR labels may contain the opaque token directly instead of a URL.
  }

  return /^[A-Za-z0-9_-]{16,256}$/.test(token) ? token : null;
}
