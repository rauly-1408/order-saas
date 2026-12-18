type Props = { size?: number | string; className?: string; label?: string };

/** Marca de confirmación con trazo redondeado, independiente de la fuente del sistema. */
export default function NoraCheckmark({ size = "1em", className = "", label }: Props) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={`pointer-events-none inline-block shrink-0 align-[-0.125em] ${className}`}
      aria-hidden={label ? undefined : true}
      role={label ? "img" : undefined}
      aria-label={label}
      focusable="false"
    >
      <path d="M5 12.5l4.5 4.5L19 7.5" />
    </svg>
  );
}
