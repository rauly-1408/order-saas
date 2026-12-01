import type { Announcement, MarketingAction, MarketingContent, PromoPoster } from "@/app/lib/storefrontMarketing";

const actionClass = "inline-flex min-h-11 max-w-full items-center justify-center rounded-full px-4 py-2 text-center text-sm font-bold break-words no-underline";
const primaryAction = `${actionClass} bg-[var(--brand-accent)] text-[var(--on-accent)]`;

function PromoActions({ actions, preview, onContinue, onNavigate, variant }: {
  actions: MarketingAction[];
  preview?: boolean;
  onContinue?: () => void;
  onNavigate?: () => void;
  variant: "hero" | "poster" | "announcement";
}) {
  if (!actions.length) return null;
  return (
    <div className={`flex flex-wrap gap-2 ${variant === "poster" ? "justify-center" : ""}`}>
      {actions.map(({ label, href }, i) => {
        const className = variant === "announcement" ? "font-bold underline underline-offset-4 break-words"
          : variant === "hero" && i === 0 ? `${actionClass} bg-[var(--brand-secondary)] text-[var(--on-secondary)]`
          : i === 0 ? `${primaryAction} ${variant === "poster" && actions.length === 1 ? "w-full" : ""}` : `${actionClass} border border-current`;
        if (preview) return <span key={i} className={className}>{label}</span>;
        if (!href) return <button key={i} type="button" className={className} onClick={onContinue}>{label}</button>;
        return <a key={i} href={href} className={className} onClick={onNavigate}>{label}</a>;
      })}
    </div>
  );
}

export function HeaderPromotion({ content, preview }: { content: MarketingContent; preview?: boolean }) {
  const Heading = preview ? "p" : "h1";
  return (
    <div className="relative max-w-3xl space-y-3 break-words text-white">
      {content.title && <Heading className="text-3xl leading-tight font-bold @lg:text-5xl" style={{ fontFamily: "var(--font-heading)" }}>{content.title}</Heading>}
      {content.body && <p className="max-w-lg whitespace-pre-wrap text-sm @lg:text-base">{content.body}</p>}
      <PromoActions actions={content.actions} preview={preview} variant="hero" />
    </div>
  );
}

export function PromotionPosterVisual({ poster, imageAlt, preview, onContinue, onNavigate }: { poster: PromoPoster; imageAlt: string; preview?: boolean; onContinue?: () => void; onNavigate?: () => void }) {
  const { image, content } = poster;
  const hasCopy = content.title || content.body || content.actions.length > 0;
  return (
    <>
      {image && (
        // eslint-disable-next-line @next/next/no-img-element -- restaurant-managed poster
        <img src={image} alt={imageAlt} className="mx-auto block max-h-[min(60dvh,520px)] w-full object-contain" />
      )}
      {hasCopy && (
        <div className="space-y-2 break-words px-4 py-4 text-center @lg:px-6">
          {content.title && <p className="text-xl leading-tight font-bold @lg:text-2xl" style={{ fontFamily: "var(--font-heading)" }}>{content.title}</p>}
          {content.body && <p className="whitespace-pre-wrap text-sm text-[var(--text-secondary)]">{content.body}</p>}
          <PromoActions actions={content.actions} preview={preview} variant="poster" onContinue={onContinue} onNavigate={onNavigate} />
        </div>
      )}
    </>
  );
}

export function AnnouncementBar({ announcement, preview }: { announcement: Announcement; preview?: boolean }) {
  if (!announcement.enabled) return null;
  const { title, body, actions } = announcement.content;
  return (
    <div className="bg-neutral-950 text-white">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-center gap-x-4 gap-y-1 px-4 py-2.5 text-center text-sm break-words">
        <p className="min-w-0"><strong>{title}</strong>{body && <span className="ml-2 text-white/85">{body}</span>}</p>
        <PromoActions actions={actions} preview={preview} variant="announcement" />
      </div>
    </div>
  );
}
