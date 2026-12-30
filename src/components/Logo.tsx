export function FaultMark({ size = 26 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
      <rect x="1.5" y="1.5" width="29" height="29" rx="7" fill="none" stroke="currentColor" strokeWidth="2.4" />
      <path d="M17 4 L12.5 13 L18 16.5 L11 28" fill="none" stroke="#e8490f" strokeWidth="2.6"
        strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  );
}
export function Wordmark() {
  return (
    <span className="wordmark"><FaultMark />Faultline</span>
  );
}
