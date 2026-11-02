import { useEffect, useRef } from 'react';
import { KONTROLO_CSS, KONTROLO_HTML } from './landing/kontroloPage';

interface Props {
  onRegister: () => void;
  onLogin: () => void;
}

const REF_KEYS = ['ref', 'convite', 'invite', 'partner', 'parceiro', 'codigo', 'code', 'p', 'c'];

export default function SalesLanding({ onRegister, onLogin }: Props) {
  const rootRef = useRef<HTMLDivElement>(null);

  // Keep partner/referral code so the sign-up form is pre-filled
  useEffect(() => {
    try {
      const sp = new URLSearchParams(window.location.search);
      const hp = new URLSearchParams(window.location.hash.split('?')[1] || '');
      let ref: string | null = null;
      for (const k of REF_KEYS) { ref = sp.get(k) || hp.get(k); if (ref) break; }
      if (ref && ref.trim().length >= 3) localStorage.setItem('minha_banca_ref_code', decodeURIComponent(ref).trim().toUpperCase());
    } catch { /* ignore */ }
  }, []);

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;

    const onClick = (ev: MouseEvent) => {
      const a = (ev.target as HTMLElement).closest('a') as HTMLAnchorElement | null;
      if (!a) return;
      const href = a.getAttribute('href') || '';
      if (/\/register/.test(href) || a.hasAttribute('data-start-register')) { ev.preventDefault(); onRegister(); }
      else if (/\/login/.test(href)) { ev.preventDefault(); onLogin(); }
      else if (href === "#" || /^https:\/\/kontrolomz\.com\/?$/.test(href)) { ev.preventDefault(); window.scrollTo({ top: 0, behavior: 'smooth' }); }
    };
    root.addEventListener('click', onClick);

    // Sticky bar: shows after hero, hides at the offer
    const bar = root.querySelector('[data-lp-sticky]');
    const hero = root.querySelector('.hero');
    const offer = root.querySelector('#oferta');
    const tick = () => {
      if (!bar || !hero) return;
      const past = hero.getBoundingClientRect().bottom < 0;
      const r = offer?.getBoundingClientRect();
      const atOffer = r && r.top < window.innerHeight && r.bottom > 0;
      bar.classList.toggle('on', past && !atOffer);
    };
    window.addEventListener('scroll', tick, { passive: true });
    tick();

    // Only one video playing at a time
    const vids = root.querySelectorAll<HTMLVideoElement>('.vcard video');
    const onPlay = (e: Event) => vids.forEach((o) => { if (o !== e.target) o.pause(); });
    vids.forEach((v) => v.addEventListener('play', onPlay));

    // Promo countdown
    const promo = root.querySelector('[data-promo-end]');
    let timer: number | undefined;
    if (promo) {
      const end = Number(promo.getAttribute('data-promo-end'));
      const now = Number(promo.getAttribute('data-promo-now'));
      const loaded = Date.now();
      const clock = promo.querySelector('[data-promo-clock]');
      const pad = (n: number) => String(n).padStart(2, '0');
      const upd = () => {
        const left = end - (now + Math.floor((Date.now() - loaded) / 1000));
        if (left <= 0) { clearInterval(timer); clock?.closest('span')?.remove(); promo.querySelector('.sep')?.remove(); if (!promo.textContent?.trim()) promo.remove(); return; }
        if (clock) clock.textContent = `${pad(Math.floor(left / 3600))}:${pad(Math.floor((left % 3600) / 60))}:${pad(left % 60)}`;
      };
      upd();
      timer = window.setInterval(upd, 1000);
    }

    return () => {
      root.removeEventListener('click', onClick);
      window.removeEventListener('scroll', tick);
      vids.forEach((v) => v.removeEventListener('play', onPlay));
      clearInterval(timer);
    };
  }, [onRegister, onLogin]);

  return (
    <>
      <style>{KONTROLO_CSS}</style>
      <div ref={rootRef} className="kontrolo-landing" dangerouslySetInnerHTML={{ __html: KONTROLO_HTML }} />
    </>
  );
}
