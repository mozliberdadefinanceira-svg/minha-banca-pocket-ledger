import { useEffect, useRef, useMemo } from "react";
import { KONTROLO_CSS, KONTROLO_HTML } from "./landing/kontroloPage";
import InteractiveDemoPhones from "./landing/InteractiveDemoPhones";

interface Props {
  onRegister: () => void;
  onLogin: () => void;
}

const REF_KEYS = ["ref", "convite", "invite", "partner", "parceiro", "codigo", "code", "p", "c"];

/**
 * The app scrolls inside its own container (#root), not the window, so window
 * scroll/scrollTo do nothing here. Find the element that actually scrolls.
 */
function getScroller(el: HTMLElement | null): HTMLElement | null {
  let n = el?.parentElement || null;
  while (n) {
    const cs = getComputedStyle(n);
    if (/(auto|scroll|overlay)/.test(cs.overflowY) && n.scrollHeight > n.clientHeight + 1) return n;
    n = n.parentElement;
  }
  return (document.scrollingElement as HTMLElement | null) || document.documentElement;
}

export default function SalesLanding({ onRegister, onLogin }: Props) {
  const rootRef = useRef<HTMLDivElement>(null);

  // Split HTML to remove the old static video section and embed InteractiveDemoPhones
  const { htmlBeforeDemo, htmlAfterDemo } = useMemo(() => {
    const [before, rest] = KONTROLO_HTML.split("<!-- Demonstração -->");
    if (!rest) {
      return { htmlBeforeDemo: KONTROLO_HTML, htmlAfterDemo: "" };
    }
    const splitIndex = rest.indexOf("<!-- Antes / depois -->");
    const after = splitIndex !== -1 ? rest.substring(splitIndex) : "";
    return {
      htmlBeforeDemo: before,
      htmlAfterDemo: after,
    };
  }, []);

  // Keep partner/referral code so the sign-up form is pre-filled
  useEffect(() => {
    try {
      const sp = new URLSearchParams(window.location.search);
      const hp = new URLSearchParams(window.location.hash.split("?")[1] || "");
      let ref: string | null = null;
      for (const k of REF_KEYS) {
        ref = sp.get(k) || hp.get(k);
        if (ref) break;
      }
      if (ref && ref.trim().length >= 3)
        localStorage.setItem("minha_banca_ref_code", decodeURIComponent(ref).trim().toUpperCase());
    } catch {
      /* ignore */
    }
  }, []);

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;

    const onClick = (ev: MouseEvent) => {
      const cur = (ev.target as HTMLElement).closest("[data-cur]") as HTMLElement | null;
      if (cur) {
        const isBr = cur.getAttribute("data-cur") === "br";
        root.querySelector("#oferta")?.classList.toggle("br", isBr);
        root.querySelectorAll("[data-cur]").forEach((b) => b.classList.toggle("on", b === cur));
        return;
      }
      const a = (ev.target as HTMLElement).closest("a") as HTMLAnchorElement | null;
      if (!a) return;
      const href = a.getAttribute("href") || "";
      if (/\/register/.test(href) || a.hasAttribute("data-start-register")) {
        ev.preventDefault();
        onRegister();
      } else if (/\/login/.test(href)) {
        ev.preventDefault();
        onLogin();
      } else if (href === "#" || /^https:\/\/kontrolomz\.com\/?$/.test(href)) {
        ev.preventDefault();
        getScroller(root)?.scrollTo({ top: 0, behavior: "smooth" });
      }
    };
    root.addEventListener("click", onClick);

    // Sticky bar: shows after the hero, hides at the offer.
    // Uses IntersectionObserver because the page scrolls inside #root, so a
    // window scroll listener would never fire.
    const bar = root.querySelector("[data-lp-sticky]");
    const hero = root.querySelector(".hero");
    const offer = root.querySelector("#oferta");
    let heroOut = false;
    let offerIn = false;
    const sync = () => bar?.classList.toggle("on", heroOut && !offerIn);
    let io: IntersectionObserver | null = null;
    if (typeof IntersectionObserver !== "undefined") {
      io = new IntersectionObserver(
        (entries) => {
          for (const e of entries) {
            if (e.target === hero) heroOut = e.boundingClientRect.bottom <= 0;
            if (e.target === offer) offerIn = e.isIntersecting;
          }
          sync();
        },
        { threshold: 0 },
      );
      if (hero) io.observe(hero);
      if (offer) io.observe(offer);
    }
    sync();

    // Promo countdown
    const promo = root.querySelector("[data-promo-end]");
    let timer: number | undefined;
    if (promo) {
      const end = Number(promo.getAttribute("data-promo-end"));
      const now = Number(promo.getAttribute("data-promo-now"));
      const loaded = Date.now();
      const clock = promo.querySelector("[data-promo-clock]");
      const pad = (n: number) => String(n).padStart(2, "0");
      const upd = () => {
        const left = end - (now + Math.floor((Date.now() - loaded) / 1000));
        if (left <= 0) {
          clearInterval(timer);
          clock?.closest("span")?.remove();
          promo.querySelector(".sep")?.remove();
          if (!promo.textContent?.trim()) promo.remove();
          return;
        }
        if (clock)
          clock.textContent = `${pad(Math.floor(left / 3600))}:${pad(Math.floor((left % 3600) / 60))}:${pad(left % 60)}`;
      };
      upd();
      timer = window.setInterval(upd, 1000);
    }

    return () => {
      root.removeEventListener("click", onClick);
      io?.disconnect();
      clearInterval(timer);
    };
  }, [onRegister, onLogin]);

  return (
    <>
      <style>{KONTROLO_CSS}</style>
      <div ref={rootRef} className="kontrolo-landing">
        <div dangerouslySetInnerHTML={{ __html: htmlBeforeDemo }} />
        <InteractiveDemoPhones onRegister={onRegister} />
        <div dangerouslySetInnerHTML={{ __html: htmlAfterDemo }} />
      </div>
    </>
  );
}
