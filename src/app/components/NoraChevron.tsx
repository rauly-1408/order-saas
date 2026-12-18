import { ChevronDown } from "lucide-react";

/** Indicador visual común de desplegables. Orientarlo con CSS no cambia el control. */
export default function NoraChevron({ className = "" }: { className?: string }) {
  return <ChevronDown aria-hidden="true" size={14} className={`pointer-events-none shrink-0 ${className}`} />;
}
