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
    (import.meta.env.VITE_APP_URL as string | undefined)?.replace(/\/$/, '') ||
    (typeof window !== 'undefined' ? window.location.origin : 'https://localhost:5173');
  const appPath = (import.meta.env.BASE_URL as string | undefined) ?? '/';
  return `${base}${appPath === '/' ? '' : appPath.replace(/\/$/, '')}/m/${encodeURIComponent(rawToken)}`;
}
