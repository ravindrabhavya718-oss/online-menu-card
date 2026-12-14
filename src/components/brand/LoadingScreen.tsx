import { BrandLogo } from './BrandLogo';

interface LoadingScreenProps {
  message?: string;
  brandName?: string;
}

export function LoadingScreen({ message = 'Preparing dining experience...', brandName = 'RK RESTAURANT – Since 1971' }: LoadingScreenProps) {
  return (
    <div
      className="flex min-h-svh flex-col items-center justify-center bg-[#141416] px-6 text-[#FAF7F2]"
      role="status"
      aria-live="polite"
    >
      <div className="animate-pulse">
        <BrandLogo brandName={brandName} theme="dark" />
      </div>
      <div className="mt-6 h-0.5 w-48 overflow-hidden rounded-full bg-[#2A2A30]">
        <div className="h-full w-1/2 animate-[pulse_1.4s_ease-in-out_infinite] rounded-full bg-[#C9A45C]" />
      </div>
      <p className="mt-4 text-xs tracking-[0.2em] text-[#D7D0C4] uppercase">{message}</p>
    </div>
  );
}
