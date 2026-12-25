// One icon set: 24 px box, 2.5 px stroke, currentColor.
import type { ReactNode } from "react";

const Icon = ({ children }: { children: ReactNode }) => (
  <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{children}</svg>
);
const speaker = <path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5z" fill="currentColor" />;
export const SoundOn = () => <Icon>{speaker}<path d="M15.5 9a4.2 4.2 0 0 1 0 6M18.3 6.4a8 8 0 0 1 0 11.2" /></Icon>;
export const SoundOff = () => <Icon>{speaker}<path d="m16 9.5 5 5m0-5-5 5" /></Icon>;
export const CoinIcon = () => <Icon><circle cx="12" cy="12" r="9" fill="var(--coin)" /><path d="M12 7.5c2 2.6 3 4 3 5.5a3 3 0 0 1-6 0c0-1.5 1-2.9 3-5.5z" fill="currentColor" stroke="none" /></Icon>;
export const CarIcon = () => <Icon><path d="M3 16v-3.5l3-1 2.5-4.5h6l3.5 4.5 3 1V16z" fill="var(--coin)" /><circle cx="7.5" cy="16.5" r="2.2" fill="currentColor" /><circle cx="16.5" cy="16.5" r="2.2" fill="currentColor" /></Icon>;
export const PauseIcon = () => <Icon><path d="M8.5 6v12M15.5 6v12" strokeWidth="4" /></Icon>;
export const HookIcon = () => <Icon><circle cx="13" cy="4.5" r="2" /><path d="M13 6.5V13a4.5 4.5 0 1 1-8 2.8L4.5 14l3 .6" /></Icon>;
