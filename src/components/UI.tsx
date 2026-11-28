import { useEffect, useId, useRef, useState } from "react";
import type { ReactNode } from "react";
import { createPortal } from "react-dom";
import { motion } from "framer-motion";
import {
  ArrowRight,
  Check,
  ChevronRight,
  HeartPulse,
  Loader2,
  X,
} from "lucide-react";
import type { Doctor } from "../data";

export function Brand({
  onClick,
  light = false,
}: {
  onClick: () => void;
  light?: boolean;
}) {
  return (
    <button
      className={`brand ${light ? "brand-light" : ""}`}
      onClick={onClick}
      aria-label="Sahyadri hospital home"
    >
      <span className="brand-mark">
        SH<span className="brand-cross">+</span>
      </span>
      <span className="brand-type">
        <strong>Sahyadri</strong>
        <span>MULTISPECIALITY HOSPITAL</span>
      </span>
    </button>
  );
}

export function Reveal({
  children,
  className = "",
  delay = 0,
}: {
  children: ReactNode;
  className?: string;
  delay?: number;
}) {
  return (
    <motion.div
      className={className}
      initial={{ opacity: 0, y: 22 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, amount: 0.1 }}
      transition={{ duration: 0.6, delay, ease: [0.22, 1, 0.36, 1] }}
    >
      {children}
    </motion.div>
  );
}

export function Avatar({
  doctor,
  size = "",
}: {
  doctor: Doctor;
  size?: string;
}) {
  return (
    <span className={`doctor-avatar ${doctor.color} ${size}`}>
      {doctor.initials}
    </span>
  );
}

export function Eyebrow({
  children,
  light = false,
}: {
  children: ReactNode;
  light?: boolean;
}) {
  return (
    <div className={`eyebrow ${light ? "eyebrow-light" : ""}`}>
      <span />
      {children}
    </div>
  );
}

export function Modal({
  title,
  children,
  onClose,
  wide = false,
}: {
  title: string;
  children: ReactNode;
  onClose: () => void;
  wide?: boolean;
}) {
  const panel = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const oldOverflow = document.body.style.overflow;
    const root = document.getElementById("root");
    const oldInert = root?.inert;
    if (root) root.inert = true;
    document.body.style.overflow = "hidden";
    const timer = setTimeout(
      () =>
        panel.current
          ?.querySelector<HTMLElement>(
            'button, input, select, textarea, [tabindex="0"]',
          )
          ?.focus(),
      40,
    );
    const keyboard = (event: KeyboardEvent) => {
      if (event.key === "Escape") closeRef.current();
      if (event.key === "Tab") {
        const focusable = Array.from(
          panel.current?.querySelectorAll<HTMLElement>(
            'button, input, select, textarea, a[href], summary, [tabindex="0"]',
          ) ?? [],
        ).filter(
          (element) =>
            !element.matches(":disabled") &&
            element.getClientRects().length > 0,
        );
        if (!focusable?.length) return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener("keydown", keyboard);
    return () => {
      clearTimeout(timer);
      document.body.style.overflow = oldOverflow;
      if (root) root.inert = oldInert ?? false;
      document.removeEventListener("keydown", keyboard);
      previous?.focus();
    };
  }, []);
  return createPortal(
    <motion.div
      className="modal-backdrop"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <motion.div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className={`modal ${wide ? "modal-wide" : ""}`}
        initial={{ y: 18, scale: 0.98 }}
        animate={{ y: 0, scale: 1 }}
        transition={{ duration: 0.22 }}
      >
        <div className="modal-heading">
          <h2 id={titleId}>{title}</h2>
          <button
            className="icon-button"
            aria-label="Close dialog"
            onClick={onClose}
          >
            <X size={20} />
          </button>
        </div>
        <div className="modal-body">{children}</div>
      </motion.div>
    </motion.div>,
    document.body,
  );
}

export function Stepper({ step }: { step: number }) {
  return (
    <ol className="stepper" aria-label="Registration progress">
      {["Your details", "Your appointment", "Review & confirm"].map(
        (label, index) => (
          <li
            key={label}
            className={`${step === index ? "active" : ""} ${step > index ? "complete" : ""}`}
            aria-current={step === index ? "step" : undefined}
          >
            <span className="step-number">
              {step > index ? <Check size={14} /> : `0${index + 1}`}
            </span>
            <span>{label}</span>
            {index < 2 && <ChevronRight size={15} className="step-arrow" />}
          </li>
        ),
      )}
    </ol>
  );
}

export function EmptyState({
  title,
  message,
  action,
}: {
  title: string;
  message: string;
  action?: ReactNode;
}) {
  return (
    <div className="empty-state">
      <HeartPulse size={32} strokeWidth={1.3} />
      <h3>{title}</h3>
      <p>{message}</p>
      {action}
    </div>
  );
}

export function TextLink({
  children,
  onClick,
  className = "",
}: {
  children: ReactNode;
  onClick: () => void;
  className?: string;
}) {
  return (
    <button className={`text-link ${className}`} onClick={onClick}>
      {children}
      <ArrowRight size={17} />
    </button>
  );
}

export function LoadStatus({
  loading,
  error,
  retry,
  label = "Loading records",
}: {
  loading?: boolean;
  error?: string;
  retry?: () => void;
  label?: string;
}) {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    setSlow(false);
    if (!loading) return;
    const timer = window.setTimeout(() => setSlow(true), 5000);
    return () => window.clearTimeout(timer);
  }, [loading]);
  if (error)
    return (
      <div className="inline-notice api-status">
        <p role="alert">{error}</p>
        {retry && (
          <button
            type="button"
            className="button button-outline button-sm"
            onClick={retry}
          >
            Try again
          </button>
        )}
      </div>
    );
  if (!loading) return null;
  return (
    <div className="inline-notice api-status" role="status">
      <Loader2 className="spin" size={17} />
      <span>
        {label}...
        {slow &&
          " Connecting to the hospital service; this can take up to a minute."}
      </span>
    </div>
  );
}

export function Pager({
  page,
  limit,
  total,
  onChange,
}: {
  page: number;
  limit: number;
  total: number;
  onChange: (page: number) => void;
}) {
  if (page === 1 && total <= limit) return null;
  return (
    <nav className="pager" aria-label="Pagination">
      <button
        className="button button-outline button-sm"
        disabled={page <= 1}
        onClick={() => onChange(page - 1)}
      >
        Previous
      </button>
      <span>
        Page {page} of {Math.max(1, Math.ceil(total / limit))}
      </span>
      <button
        className="button button-outline button-sm"
        disabled={page * limit >= total}
        onClick={() => onChange(page + 1)}
      >
        Next
      </button>
    </nav>
  );
}
