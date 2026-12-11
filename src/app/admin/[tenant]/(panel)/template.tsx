"use client";

import { usePathname } from "next/navigation";
import { useLayoutEffect, useRef, type ReactNode } from "react";

const overlay = ".fixed, .sticky, [role='dialog'], [role='alertdialog'], [data-panel-bottom-bar]";
const block = "div, header, nav, section, article, aside, details, form, ul, ol, h1, h2, a";

function visibleBlocks(parent: Element) {
  return Array.from(parent.children).filter(element => {
    if (!element.matches(block) || element.matches(overlay) || element.hasAttribute("aria-hidden") || !element.getClientRects().length) return false;
    const rect = element.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  });
}

function entryBlocks(root: HTMLElement) {
  let blocks = visibleBlocks(root);
  for (let depth = 0; depth < 3 && blocks.length === 1 && blocks[0].matches("div"); depth++) {
    const children = visibleBlocks(blocks[0]);
    if (!children.length) break;
    blocks = children;
  }

  const isGrid = (element: Element) => getComputedStyle(element).display.endsWith("grid");
  function expand(element: Element, depth: number): Element[] {
    if (depth >= 2 || !element.matches("div, section")) return [element];
    const children = visibleBlocks(element);
    if (!children.length) return [element];
    if (isGrid(element) && children.length > 1) return children;
    if (children.some(isGrid)) return children.flatMap(child => expand(child, depth + 1));
    return [element];
  }

  return blocks.flatMap(element => expand(element, 0));
}

export default function PanelTemplate({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const content = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const root = content.current;
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    if (!root || motion.matches || typeof root.animate !== "function") return;

    const seen = new WeakSet<Element>();
    const revealed = new WeakSet<Element>();
    const animations = new Set<Animation>();
    const easing = "cubic-bezier(0.22, 1, 0.36, 1)";
    let frame = 0;

    function animate(element: Element, frames: Keyframe[], duration: number, delay = 0) {
      const animation = element.animate(frames, { duration, delay, easing, fill: "backwards" });
      animations.add(animation);
      animation.onfinish = () => animations.delete(animation);
    }

    function enter() {
      if (!root || motion.matches) return;
      const visible = entryBlocks(root).filter(element => {
        const rect = element.getBoundingClientRect();
        return rect.bottom > 0 && rect.top < window.innerHeight;
      });
      const heading = root.querySelector("h1");
      if (heading && heading.getClientRects().length && !revealed.has(heading)) {
        revealed.add(heading);
        animate(heading, [
          { clipPath: "inset(-0.2em 100% -0.2em -0.2em)", translate: "0 0.3em" },
          { clipPath: "inset(-0.2em -0.2em -0.2em -0.2em)", translate: "none" },
        ], 480);
      }

      visible.slice(0, 12).forEach((element, index) => {
        if (seen.has(element)) return;
        seen.add(element);
        const isHeading = Boolean(heading && element.contains(heading));
        const hasOverlay = element.querySelector(overlay);
        // Un ancestro transformado cambia el anclaje de los controles fijos.
        if (hasOverlay) {
          animate(element, [{ opacity: 0.45 }, { opacity: 1 }], 360, index * 36);
        } else if (isHeading) {
          animate(element, [
            { opacity: 0.55, transform: "translateX(-12px)" },
            { opacity: 1, transform: "none" },
          ], 420);
        } else {
          animate(element, [
            { opacity: 0, transform: "translate(-8px, 18px) scale(0.982)" },
            { opacity: 1, transform: "none" },
          ], 520, Math.min(index, 9) * 46 + 45);
        }
      });
    }

    enter();
    // Agrupa los cambios de la carga inicial en un solo cálculo por fotograma.
    const observer = new MutationObserver(() => {
      if (frame) return;
      frame = requestAnimationFrame(() => { frame = 0; enter(); });
    });
    observer.observe(root, { childList: true, subtree: true });
    const timeout = window.setTimeout(() => observer.disconnect(), 1600);
    const cancel = () => {
      animations.forEach(animation => animation.cancel());
      animations.clear();
    };
    motion.addEventListener("change", cancel);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
      window.clearTimeout(timeout);
      motion.removeEventListener("change", cancel);
      cancel();
    };
  }, [pathname]);

  return <div ref={content}>{children}</div>;
}
