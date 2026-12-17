"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import Lenis from "lenis";
import { useReducedMotion } from "framer-motion";

function hasNestedScrollContainer(target: HTMLElement | null, boundary: HTMLElement): boolean {
  let node: HTMLElement | null = target;
  while (node && node !== boundary) {
    if (
      node.hasAttribute("data-lenis-prevent") ||
      node.getAttribute("role") === "dialog" ||
      node.getAttribute("role") === "listbox" ||
      node.hasAttribute("cmdk-list") ||
      node.tagName === "TEXTAREA" ||
      node.tagName === "SELECT"
    ) {
      return true;
    }
    const style = window.getComputedStyle(node);
    const oy = style.overflowY;
    if ((oy === "auto" || oy === "scroll") && node.scrollHeight > node.clientHeight + 2) {
      return true;
    }
    node = node.parentElement;
  }
  return false;
}

export function PortalScrollArea({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const prefersReducedMotion = useReducedMotion();
  const wrapperRef = useRef<HTMLElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const lenisRef = useRef<Lenis | null>(null);

  useEffect(() => {
    const wrapper = wrapperRef.current;
    const content = contentRef.current;
    if (prefersReducedMotion || !wrapper || !content || typeof window === "undefined") return;

    const lenis = new Lenis({
      wrapper,
      content,
      lerp: 0.12,
      duration: 0.9,
      smoothWheel: true,
      wheelMultiplier: 0.95,
      touchMultiplier: 1.15,
      prevent: (node) => hasNestedScrollContainer(node, wrapper),
    });
    lenisRef.current = lenis;

    const resizeObserver = new ResizeObserver(() => {
      lenis.resize();
    });
    resizeObserver.observe(content);
    resizeObserver.observe(wrapper);

    let rafId = 0;
    const raf = (time: number) => {
      lenis.raf(time);
      rafId = window.requestAnimationFrame(raf);
    };
    rafId = window.requestAnimationFrame(raf);

    return () => {
      window.cancelAnimationFrame(rafId);
      resizeObserver.disconnect();
      lenis.destroy();
      lenisRef.current = null;
    };
  }, [prefersReducedMotion]);

  useEffect(() => {
    if (lenisRef.current) {
      lenisRef.current.scrollTo(0, { immediate: true });
    } else if (wrapperRef.current) {
      wrapperRef.current.scrollTop = 0;
    }
  }, [pathname]);

  return (
    <main ref={wrapperRef} className="workspace-atmosphere flex-1 overflow-y-auto">
      <div ref={contentRef} className="p-4 lg:p-7">
        {children}
      </div>
    </main>
  );
}
