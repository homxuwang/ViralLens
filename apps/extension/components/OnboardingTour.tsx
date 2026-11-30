import { useEffect, useLayoutEffect, useState } from 'react';
import { ONBOARDING_STEPS, type OnboardingStep } from '../lib/onboarding';

interface SpotlightRect {
  top: number;
  left: number;
  width: number;
  height: number;
}

export function OnboardingTour({
  active,
  stepIndex,
  onStepChange,
  onNavigate,
  onEnsureWechatTarget,
  onFinish,
}: {
  active: boolean;
  stepIndex: number;
  onStepChange: (next: number) => void;
  onNavigate: (section: number) => void;
  onEnsureWechatTarget: () => void;
  onFinish: () => void;
}) {
  const [rect, setRect] = useState<SpotlightRect | null>(null);
  const step: OnboardingStep | undefined = ONBOARDING_STEPS[stepIndex];

  useEffect(() => {
    if (!active || !step) return;
    onNavigate(step.section);
    if (step.requireWechatTarget) onEnsureWechatTarget();
  }, [active, step, onNavigate, onEnsureWechatTarget]);

  useLayoutEffect(() => {
    if (!active || !step) {
      setRect(null);
      return;
    }

    let rafId = 0;
    let observer: ResizeObserver | undefined;

    const measure = () => {
      const target = document.querySelector<HTMLElement>(step.selector);
      if (!target) {
        setRect(null);
        return;
      }
      const box = target.getBoundingClientRect();
      if (box.width === 0 && box.height === 0) {
        setRect(null);
        return;
      }
      setRect({
        top: Math.max(4, box.top - 4),
        left: Math.max(4, box.left - 4),
        width: Math.min(window.innerWidth - 8, box.width + 8),
        height: box.height + 8,
      });
    };

    const locateAndMeasure = () => {
      const target = document.querySelector<HTMLElement>(step.selector);
      if (target) {
        target.scrollIntoView({ behavior: 'smooth', block: 'center' });
        if (typeof ResizeObserver !== 'undefined') {
          observer = new ResizeObserver(measure);
          observer.observe(target);
        }
      }
      measure();
      // Re-measure after smooth scroll settles.
      window.setTimeout(measure, 240);
    };

    rafId = window.requestAnimationFrame(locateAndMeasure);
    window.addEventListener('resize', measure);
    window.addEventListener('scroll', measure, true);

    return () => {
      window.cancelAnimationFrame(rafId);
      observer?.disconnect();
      window.removeEventListener('resize', measure);
      window.removeEventListener('scroll', measure, true);
    };
  }, [active, step]);

  useEffect(() => {
    if (!active || !step) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onFinish();
      } else if (event.key === 'ArrowRight') {
        event.preventDefault();
        if (stepIndex + 1 < ONBOARDING_STEPS.length) onStepChange(stepIndex + 1);
        else onFinish();
      } else if (event.key === 'ArrowLeft' && stepIndex > 0) {
        event.preventDefault();
        onStepChange(stepIndex - 1);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [active, step, stepIndex, onStepChange, onFinish]);

  if (!active || !step) return null;

  const total = ONBOARDING_STEPS.length;
  const isFirst = stepIndex === 0;
  const isLast = stepIndex === total - 1;

  // Place popover below the highlighted element when room allows, else above or anchored near bottom.
  const viewportHeight = typeof window !== 'undefined' ? window.innerHeight : 720;
  let popoverTop = 80;
  if (rect) {
    const spaceBelow = viewportHeight - (rect.top + rect.height);
    const spaceAbove = rect.top;
    if (spaceBelow >= 210) {
      popoverTop = Math.min(viewportHeight - 210, rect.top + rect.height + 10);
    } else if (spaceAbove >= 210) {
      popoverTop = Math.max(12, rect.top - 210);
    } else {
      popoverTop = Math.max(12, viewportHeight - 220);
    }
  }

  return (
    <div className="tour-layer" role="dialog" aria-modal="true" aria-label={step.title}>
      {rect ? (
        <div
          className="tour-spotlight"
          style={{
            top: `${rect.top}px`,
            left: `${rect.left}px`,
            width: `${rect.width}px`,
            height: `${rect.height}px`,
          }}
        />
      ) : (
        <div className="tour-backdrop" />
      )}
      <div className="tour-popover" style={{ top: `${popoverTop}px` }}>
        <div className="row">
          <span className="badge">新手引导 · {stepIndex + 1} / {total}</span>
          <button type="button" className="tour-skip" onClick={onFinish}>跳过</button>
        </div>
        <div className="tour-progress" aria-hidden="true">
          <span style={{ width: `${((stepIndex + 1) / total) * 100}%` }} />
        </div>
        <h3>{step.title}</h3>
        <p>{step.description}</p>
        <div className="tour-actions">
          <button type="button" disabled={isFirst} onClick={() => onStepChange(stepIndex - 1)}>上一步</button>
          <button
            type="button"
            className="primary-btn tour-next"
            onClick={() => (isLast ? onFinish() : onStepChange(stepIndex + 1))}
          >
            {isLast ? '完成并开始使用' : '下一步'}
          </button>
        </div>
      </div>
    </div>
  );
}
