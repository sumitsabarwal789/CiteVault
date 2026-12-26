/** Citation brackets around a dot: a pointer to a source. Also in app/icon.svg. */
export function Logo({ className = "size-8" }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" aria-hidden="true" className={className}>
      <rect width="32" height="32" rx="8" className="fill-[#111] dark:fill-white" />
      <path d="M13 8H9v16h4M19 8h4v16h-4" fill="none" className="stroke-white dark:stroke-[#111]" strokeWidth="2.6" />
      <circle cx="16" cy="16" r="2.6" fill="#3d9bf0" />
    </svg>
  );
}
