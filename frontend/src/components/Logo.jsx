/** Cloud mark used in the login card and the top bar. */
export default function Logo({ className = "h-9 w-9" }) {
  return (
    <span className={`inline-flex items-center justify-center rounded-xl bg-cyan-400/15 ring-1 ring-cyan-300/40 ${className}`}>
      <svg viewBox="0 0 32 32" className="h-5 w-5 text-cyan-200" aria-hidden="true">
        <path
          fill="currentColor"
          d="M23.5 13.2a6.2 6.2 0 0 0-11.7-2.1A5 5 0 0 0 8 16.5 4.5 4.5 0 0 0 9.2 25h13.2a5.2 5.2 0 0 0 1.1-11.8Z"
        />
      </svg>
    </span>
  );
}
