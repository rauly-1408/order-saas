"use client";

import { useId, useLayoutEffect, useRef, useState, type HTMLAttributes, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";

export function menuPosition(anchor: HTMLElement, menu: HTMLElement, preferredWidth: number, align: "start" | "end" = "start") {
  const visual = window.visualViewport;
  const leftEdge = visual?.offsetLeft ?? 0;
  const topEdge = visual?.offsetTop ?? 0;
  const rightEdge = leftEdge + (visual?.width ?? window.innerWidth);
  const bottomEdge = topEdge + (visual?.height ?? window.innerHeight);
  const bounds = anchor.getBoundingClientRect();
  const panel = anchor.closest(".panel");
  const header = panel?.querySelector(".panel-mobile-bar")?.getBoundingClientRect();
  const top = Math.max(topEdge, header?.bottom ?? topEdge);
  let bottom = bottomEdge;
  panel?.querySelectorAll("[data-panel-bottom-bar]").forEach(bar => {
    const rect = bar.getBoundingClientRect();
    if (rect.height && rect.bottom > top && rect.top < bottom) bottom = rect.top;
  });

  const margin = 8;
  const gap = 6;
  const width = Math.min(preferredWidth, rightEdge - leftEdge - 2 * margin);
  menu.style.width = `${width}px`;
  const desired = Math.min(420, menu.scrollHeight + 2);
  const belowTop = Math.max(bounds.bottom + gap, top + margin);
  const aboveBottom = Math.min(bounds.top - gap, bottom - margin);
  const below = bottom - margin - belowTop;
  const above = aboveBottom - top - margin;
  const opensAbove = below < desired && above > below;
  const left = align === "end" ? bounds.right - width : bounds.left;
  return {
    left: Math.max(leftEdge + margin, Math.min(left, rightEdge - width - margin)),
    top: opensAbove ? aboveBottom : belowTop,
    width,
    maxHeight: Math.max(0, Math.min(420, opensAbove ? above : below)),
    above: opensAbove,
  };
}

export default function AnchoredMenu({ anchor, width, align, onClose, className = "", children, ...props }: HTMLAttributes<HTMLDivElement> & {
  anchor: RefObject<HTMLElement | null>;
  width?: number;
  align?: "start" | "end";
  onClose: () => void;
}) {
  const menu = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  useLayoutEffect(() => { close.current = onClose; }, [onClose]);

  useLayoutEffect(() => {
    const trigger = anchor.current;
    const element = menu.current;
    if (!trigger || !element) return;
    const place = () => {
      const position = menuPosition(trigger, element, width ?? trigger.getBoundingClientRect().width, align);
      Object.assign(element.style, {
        left: `${position.left}px`, top: `${position.top}px`, maxHeight: `${position.maxHeight}px`,
        transform: position.above ? "translateY(-100%)" : "", visibility: position.maxHeight > 0 ? "visible" : "hidden",
      });
    };
    place();
    const outside = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!element.contains(target) && !trigger.contains(target)) close.current();
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      close.current();
      trigger.focus({ preventScroll: true });
    };
    const tab = (event: KeyboardEvent) => {
      if (event.key !== "Tab" || event.shiftKey || document.activeElement !== trigger) return;
      const first = element.querySelector<HTMLElement>("button:not(:disabled), a[href]");
      if (!first) return;
      event.preventDefault();
      first.focus({ preventScroll: true });
    };
    const scroll = (event: Event) => {
      if (event.target instanceof Node && element.contains(event.target)) return;
      place();
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    trigger.addEventListener("keydown", tab);
    window.addEventListener("scroll", scroll, true);
    window.addEventListener("resize", place);
    const viewport = window.visualViewport;
    viewport?.addEventListener("resize", place);
    viewport?.addEventListener("scroll", place);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", escape);
      trigger.removeEventListener("keydown", tab);
      window.removeEventListener("scroll", scroll, true);
      window.removeEventListener("resize", place);
      viewport?.removeEventListener("resize", place);
      viewport?.removeEventListener("scroll", place);
    };
  }, [anchor, align, width]);

  if (typeof document === "undefined") return null;
  return createPortal(<div {...props} ref={menu} style={{ visibility: "hidden" }}
    className={`fixed z-[80] overflow-y-auto overscroll-contain rounded-xl border border-[var(--p-line)] bg-[var(--p-surface)] text-[var(--p-ink)] shadow-xl ${className}`}>{children}</div>,
  anchor.current?.closest(".panel") ?? document.body);
}

export function ActionMenu({ label, button, className, width, children }: {
  label: string;
  button: ReactNode;
  className: string;
  width: number;
  children: (close: () => void) => ReactNode;
}) {
  const trigger = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const id = useId();
  const close = () => setOpen(false);
  return <>
    <button ref={trigger} type="button" className={className} aria-label={label} aria-expanded={open}
      aria-controls={open ? id : undefined} onClick={() => setOpen(value => !value)}>{button}</button>
    {open && <AnchoredMenu id={id} anchor={trigger} width={width} align="end" onClose={close} className="p-1">
      {children(close)}
    </AnchoredMenu>}
  </>;
}
