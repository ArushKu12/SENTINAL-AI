import { ArrowLeft, ArrowRight, X } from 'lucide-react';
import { useEffect, useLayoutEffect, useState, useSyncExternalStore } from 'react';

/**
 * A small guided tour: a dimmed screen with a "spotlight" on one element and
 * a card explaining it. Elements opt in with data-tour="<id>". Steps whose
 * element is not on the page are skipped, so one tour works on any page.
 *
 * Each tour runs once automatically (remembered in localStorage) and can be
 * replayed from the "?" button in the header.
 */

interface Step {
  target?: string; // data-tour id; none = centered card
  title: string;
  text: string;
}

export type TourName = 'main' | 'incident';

const TOURS: Record<TourName, Step[]> = {
  main: [
    {
      title: 'Welcome to SENTINEL 👋',
      text: 'SENTINEL watches your alarms, finds out why something broke, suggests a fix, and checks that the fix worked. This one-minute tour shows you around.',
    },
    {
      target: 'nav-needs-you',
      title: 'Needs you',
      text: 'Anything waiting for a person shows up here, with a count. If this is empty, you have nothing to do.',
    },
    {
      target: 'nav-incidents',
      title: 'Incidents',
      text: 'Every alarm becomes an incident: one ticket that records everything that happens, from the alarm to the fix.',
    },
    {
      target: 'needs-you-card',
      title: 'Your to-do list',
      text: 'The same "Needs you" list, on the home page. Each line says what is waiting and why. Click one to open it.',
    },
    {
      target: 'activity',
      title: 'Live activity',
      text: 'What SENTINEL is doing right now, across all incidents. It refreshes by itself every few seconds.',
    },
    {
      target: 'mode-pill',
      title: 'How much the AI may do',
      text: '"Watch only": it only explains. "Ask me first": every fix waits for your click (the safe default). "Auto-fix": safe fixes your rules allow run on their own. Click to change it.',
    },
    {
      target: 'nav-rules',
      title: 'Rules',
      text: 'Rules decide which fixes may run on their own and which always need you. For example: "anything in production needs a human".',
    },
    {
      target: 'theme',
      title: 'Dark or light',
      text: 'Switch between dark and light colors here. SENTINEL remembers your choice next time.',
    },
    {
      target: 'simulate',
      title: 'Try it out',
      text: 'Demo mode only: fire a fake alarm and watch SENTINEL handle it from start to finish.',
    },
    {
      target: 'help',
      title: 'Lost? Click here',
      text: 'Replay this tour any time. Incident pages have their own short tour too.',
    },
  ],
  incident: [
    {
      target: 'banner',
      title: 'Start here',
      text: 'This line always tells you what is happening right now, and whether you need to do anything.',
    },
    {
      target: 'stepper',
      title: 'Progress',
      text: 'Every incident moves through these five stages: alarm, AI investigation, fix, checking the fix, resolved.',
    },
    {
      target: 'rca',
      title: 'What went wrong',
      text: 'The AI\'s explanation in plain words. "How sure" is checked by code against the clues, so it cannot just be made up.',
    },
    {
      target: 'fix-card',
      title: 'Suggested fix',
      text: 'What the AI wants to do about it, why, and how risky it is. If it waits for you, approve or reject it here.',
    },
    {
      target: 'clues',
      title: 'Clues',
      text: 'Every piece of data the AI looked at. Red means a problem was found. Click to see the raw data.',
    },
    {
      target: 'timeline',
      title: 'What happened',
      text: 'Every step, newest first: alarm, investigation, fix, check. Useful to see who did what and when.',
    },
  ],
};

// --- tiny global store, so the header button can start a tour ---------------
let active: { name: TourName; index: number } | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());
const subscribe = (l: () => void) => (listeners.add(l), () => listeners.delete(l));
const seenKey = (n: TourName) => `sentinel.tour.${n}`;

export function startTour(name: TourName) {
  active = { name, index: 0 };
  emit();
}
function finish() {
  if (active) localStorage.setItem(seenKey(active.name), '1');
  active = null;
  emit();
}

/** Start `name` automatically the first time this page is visited. */
export function useTour(name: TourName) {
  useEffect(() => {
    if (localStorage.getItem(seenKey(name))) return;
    const t = setTimeout(() => !active && startTour(name), 900); // let the page render first
    return () => clearTimeout(t);
  }, [name]);
}

const findEl = (id?: string) => (id ? document.querySelector<HTMLElement>(`[data-tour="${id}"]`) : null);

export function TourOverlay() {
  const state = useSyncExternalStore(subscribe, () => active);
  const [rect, setRect] = useState<DOMRect | null>(null);

  // The visible steps: those without a target, or whose target exists now.
  const steps = state ? TOURS[state.name].filter((s) => !s.target || findEl(s.target)) : [];
  const step = state ? steps[Math.min(state.index, steps.length - 1)] : undefined;

  useLayoutEffect(() => {
    if (!step) return;
    const el = findEl(step.target);
    if (!el) return setRect(null);
    el.scrollIntoView({ block: 'center', behavior: 'smooth' });
    const update = () => setRect(el.getBoundingClientRect());
    const t = setTimeout(update, 350); // after the smooth scroll
    update();
    window.addEventListener('resize', update);
    window.addEventListener('scroll', update, true);
    return () => {
      clearTimeout(t);
      window.removeEventListener('resize', update);
      window.removeEventListener('scroll', update, true);
    };
  }, [step]);

  useEffect(() => {
    if (!state) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') finish();
      if (e.key === 'ArrowRight') go(1);
      if (e.key === 'ArrowLeft') go(-1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  if (!state || !step) return null;
  const index = Math.min(state.index, steps.length - 1);
  const last = index === steps.length - 1;
  function go(d: number) {
    if (!active) return;
    const next = index + d;
    if (next >= steps.length) return finish();
    active = { ...active, index: Math.max(0, next) };
    emit();
  }

  // Card placement: below the target if there is room, else above; centered if no target.
  const pad = 8;
  const cardW = 340;
  let style: React.CSSProperties = { left: '50%', top: '50%', transform: 'translate(-50%, -50%)' };
  if (rect && step.target) {
    const below = rect.bottom + 190 < window.innerHeight;
    const left = Math.min(Math.max(16, rect.left), window.innerWidth - cardW - 16);
    style = below ? { left, top: rect.bottom + pad + 8 } : { left, top: Math.max(16, rect.top - pad - 8), transform: 'translateY(-100%)' };
  }

  return (
    <div className="fixed inset-0 z-50">
      {rect && step.target ? (
        <div
          className="pointer-events-none absolute rounded-xl ring-2 ring-brand transition-all duration-300"
          style={{
            left: rect.left - pad,
            top: rect.top - pad,
            width: rect.width + pad * 2,
            height: rect.height + pad * 2,
            boxShadow: '0 0 0 9999px rgba(5, 8, 12, 0.72)',
          }}
        />
      ) : (
        <div className="absolute inset-0 bg-[rgba(5,8,12,0.72)]" />
      )}
      {/* Clicks outside the card do nothing, so the tour can't be lost by accident. */}
      <div className="absolute inset-0" />
      <div
        role="dialog"
        aria-label={step.title}
        className="absolute rounded-xl border border-line-strong bg-panel p-5 shadow-2xl"
        style={{ ...style, width: cardW }}
      >
        <div className="mb-1 flex items-start justify-between gap-3">
          <div className="text-[15px] font-semibold text-white">{step.title}</div>
          <button onClick={finish} className="text-mute hover:text-white" aria-label="Close tour">
            <X className="h-4 w-4" />
          </button>
        </div>
        <p className="text-[13px] leading-relaxed text-soft">{step.text}</p>
        <div className="mt-4 flex items-center justify-between">
          <div className="flex gap-1">
            {steps.map((_, i) => (
              <span key={i} className={`h-1.5 w-1.5 rounded-full ${i === index ? 'bg-brand' : 'bg-line-strong'}`} />
            ))}
          </div>
          <div className="flex gap-2">
            {index > 0 && (
              <button onClick={() => go(-1)} className="inline-flex h-8 items-center gap-1 rounded-lg px-2.5 text-xs text-mute hover:text-white">
                <ArrowLeft className="h-3.5 w-3.5" /> Back
              </button>
            )}
            <button
              onClick={() => go(1)}
              className="inline-flex h-8 items-center gap-1 rounded-lg bg-brand px-3 text-xs font-semibold text-on-accent hover:brightness-110"
            >
              {last ? 'Got it' : 'Next'} {!last && <ArrowRight className="h-3.5 w-3.5" />}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
