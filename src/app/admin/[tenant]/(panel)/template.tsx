"use client";

import { usePathname } from "next/navigation";
import { useLayoutEffect, useRef, type ReactNode } from "react";

const overlay = ".fixed, .sticky, [role='dialog'], [role='alertdialog'], [data-panel-bottom-bar]";
const block = "div, header, nav, section, article, aside, details, form, ul, ol, h1, h2";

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

  return blocks.flatMap(element => {
    if (!element.matches("div") || element.querySelector(overlay)) return [element];
    const children = visibleBlocks(element);
    const grid = children.length === element.childElementCount && children.length > 1 && getComputedStyle(element).display === "grid";
    return grid ? children : [element];
  });
}

export default function PanelTemplate({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const content = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const root = content.current;
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    if (!root || motion.matches || typeof root.animate !== "function") return;

    const seen = new WeakSet<Element>();
    const animations = new Set<Animation>();
    function enter() {
      if (!root || motion.matches) return;
      const visible = entryBlocks(root).filter(element => {
        const rect = element.getBoundingClientRect();
        return rect.bottom > 0 && rect.top < window.innerHeight;
      });
      visible.slice(0, 9).forEach((element, index) => {
        if (seen.has(element)) return;
        seen.add(element);
        // Un ancestro transformado cambia el anclaje de los controles fijos.
        const hasOverlay = element.querySelector(overlay);
        const frames = hasOverlay
          ? [{ opacity: 0.25 }, { opacity: 1 }]
          : [{ opacity: 0.25, translate: "0 9px" }, { opacity: 1, translate: "none" }];
        const animation = element.animate(frames, {
          duration: 320,
          delay: index * 36,
          easing: "cubic-bezier(0.2, 0.75, 0.25, 1)",
          fill: "backwards",
        });
        animations.add(animation);
        animation.onfinish = () => animations.delete(animation);
      });
    }

    enter();
    // Incluye los datos que sustituyen al estado de carga inicial.
    const observer = new MutationObserver(enter);
    observer.observe(root, { childList: true, subtree: true });
    const timeout = window.setTimeout(() => observer.disconnect(), 1600);
    const cancel = () => {
      animations.forEach(animation => animation.cancel());
      animations.clear();
    };
    motion.addEventListener("change", cancel);
    return () => {
      observer.disconnect();
      window.clearTimeout(timeout);
      motion.removeEventListener("change", cancel);
      cancel();
    };
  }, [pathname]);

  return <div ref={content}>{children}</div>;
}
