"use client";

/**
 * Academix design system primitives (deep teal, light + dark via tokens in
 * app/globals.css). Existing exports (Card, Button, Modal, Field, Input,
 * Select, Textarea, StatusPill, GradePill, Alert, PhotoUpload, StatCard,
 * DataTable, EmptyState, Skeleton, Toast, GlassCard/GlassButton) keep their
 * names and props so current importers keep working; new code should prefer
 * PageHeader, Tabs, FormField, DataTable columns/rows and ThemeToggle.
 */
import React, { useEffect, useId, useRef, useState } from "react";
import {
  BadgeCheck,
  CalendarCheck,
  CalendarDays,
  CircleAlert,
  CircleCheck,
  Clock,
  GraduationCap,
  Inbox,
  Info,
  LoaderCircle,
  Monitor,
  Moon,
  Sun,
  TriangleAlert,
  Upload,
  User,
  Users,
  Wallet,
  X,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/cn";

/* ------------------------------------------------------------------ theme */

export type ThemePreference = "system" | "light" | "dark";
export const THEME_STORAGE_KEY = "academix-theme";

function applyTheme(pref: ThemePreference) {
  const dark =
    pref === "dark" ||
    (pref === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.classList.toggle("dark", dark);
  document.documentElement.style.colorScheme = dark ? "dark" : "light";
}

/** System → Light → Dark cycle; persisted in localStorage, no-flash via layout script. */
export function ThemeToggle({ className, variant }: { className?: string; variant?: "pill" }) {
  const [pref, setPref] = useState<ThemePreference>("system");

  useEffect(() => {
    const stored = localStorage.getItem(THEME_STORAGE_KEY);
    const pref = stored === "light" || stored === "dark" || stored === "system" ? stored : "system";
    setPref(pref);
    // Keep the document in sync with the stored preference (e.g. after
    // sign-out navigation) so the pill never disagrees with the page.
    applyTheme(pref);
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = () => {
      if ((localStorage.getItem(THEME_STORAGE_KEY) || "system") === "system") applyTheme("system");
    };
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  if (variant === "pill") {
    const dark =
      pref === "dark" ||
      (pref === "system" &&
        typeof window !== "undefined" &&
        window.matchMedia("(prefers-color-scheme: dark)").matches);
    const choose = (value: ThemePreference) => {
      setPref(value);
      localStorage.setItem(THEME_STORAGE_KEY, value);
      applyTheme(value);
    };
    return (
      <div
        role="group"
        aria-label="Colour theme"
        className={cn(
          "flex items-center gap-1 rounded-full border border-border bg-surface-muted p-1",
          className
        )}
      >
        {(
          [
            { value: "light" as const, label: "Light", Icon: Sun },
            { value: "dark" as const, label: "Dark", Icon: Moon },
          ]
        ).map(({ value, label, Icon }) => {
          const active = dark === (value === "dark");
          return (
            <button
              key={value}
              type="button"
              aria-pressed={active}
              onClick={() => choose(value)}
              className={cn(
                "inline-flex min-h-9 items-center gap-1.5 rounded-full px-3.5 py-1.5 text-sm font-medium transition-colors",
                active
                  ? "bg-primary text-primary-foreground"
                  : "text-on-surface-v2 hover:text-on-surface"
              )}
            >
              <Icon className="h-4 w-4" aria-hidden="true" />
              {label}
            </button>
          );
        })}
      </div>
    );
  }
  const next: Record<ThemePreference, ThemePreference> = {
    system: "light",
    light: "dark",
    dark: "system",
  };
  const Icon = pref === "dark" ? Moon : pref === "light" ? Sun : Monitor;
  const label = `Theme: ${pref}. Switch to ${next[pref]} theme`;

  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={() => {
        const value = next[pref];
        setPref(value);
        localStorage.setItem(THEME_STORAGE_KEY, value);
        applyTheme(value);
      }}
      className={cn(
        "grid h-11 w-11 shrink-0 place-items-center rounded-full border border-border bg-surface text-on-surface-v2 transition-colors hover:bg-surface-muted hover:text-on-surface",
        className
      )}
    >
      <Icon className="h-5 w-5" aria-hidden="true" />
    </button>
  );
}

/* ------------------------------------------------------------------ basics */

const CARD = "bg-surface border border-border rounded-lg shadow-card text-on-surface transition-shadow duration-200 hover:shadow-md";
const INPUT =
  "w-full min-h-11 bg-surface border border-border rounded-md px-3 py-2.5 text-sm text-on-surface shadow-sm placeholder:text-muted transition-[border-color,box-shadow] duration-150 hover:border-border-hover focus:outline-none focus:ring-[3px] focus:ring-primary/25 focus:border-primary disabled:opacity-60 aria-[invalid=true]:border-rose-500 aria-[invalid=true]:ring-rose-500/25";

export function Card({ className, children, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div className={cn(CARD, className)} {...props}>
      {children}
    </div>
  );
}

export type ButtonVariant = "primary" | "ghost" | "danger" | "subtle";
export type ButtonSize = "sm" | "md" | "lg";

export function buttonClasses(
  variant: ButtonVariant = "primary",
  size: ButtonSize = "md",
  className?: string
) {
  const variants: Record<ButtonVariant, string> = {
    primary:
      "bg-primary text-primary-foreground font-semibold hover:bg-primary-hover shadow-sm",
    ghost:
      "bg-surface border border-border text-on-surface-v2 hover:bg-surface-muted hover:border-border-hover hover:text-on-surface",
    danger: "bg-rose-600 text-white font-semibold hover:bg-rose-700 shadow-sm",
    subtle: "text-primary hover:bg-primary-light/60 font-medium",
  };
  const sizes: Record<ButtonSize, string> = {
    sm: "min-h-9 px-3 py-1.5 text-[13px]",
    md: "min-h-11 px-4 py-2.5 text-sm",
    lg: "min-h-12 px-5 py-3 text-[15px]",
  };
  return cn(
    "inline-flex items-center justify-center gap-2 rounded-md transition-[background-color,color,transform,box-shadow] duration-150 active:scale-[0.98] focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/50 disabled:cursor-not-allowed disabled:opacity-40 disabled:saturate-50 disabled:shadow-none",
    variants[variant],
    sizes[size],
    className
  );
}

export function Button({
  variant = "primary",
  size = "md",
  loading = false,
  className,
  children,
  disabled,
  type = "button",
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
}) {
  return (
    <button
      type={type}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={buttonClasses(variant, size, className)}
      {...props}
    >
      {loading && <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />}
      {children}
    </button>
  );
}

export type PillTone = "success" | "warning" | "error" | "danger" | "info" | "primary" | "neutral";

export function StatusPill({
  tone = "neutral",
  dot = false,
  className,
  children,
}: {
  tone?: PillTone;
  dot?: boolean;
  className?: string;
  children: React.ReactNode;
}) {
  const tones: Record<PillTone, string> = {
    success:
      "text-emerald-800 bg-emerald-100 border-emerald-200 dark:text-emerald-200 dark:bg-emerald-950 dark:border-emerald-800",
    warning:
      "text-amber-800 bg-amber-100 border-amber-200 dark:text-amber-200 dark:bg-amber-950 dark:border-amber-800",
    error:
      "text-rose-800 bg-rose-100 border-rose-200 dark:text-rose-200 dark:bg-rose-950 dark:border-rose-800",
    danger:
      "text-rose-800 bg-rose-100 border-rose-200 dark:text-rose-200 dark:bg-rose-950 dark:border-rose-800",
    info: "text-teal-800 bg-teal-100 border-teal-200 dark:text-teal-200 dark:bg-teal-950 dark:border-teal-800",
    primary: "text-primary-foreground bg-primary border-primary",
    neutral: "text-on-surface-v2 bg-surface-muted border-border",
  };
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-1 text-xs font-semibold",
        tones[tone],
        className
      )}
    >
      {dot && <span className="h-1.5 w-1.5 rounded-full bg-current" aria-hidden="true" />}
      {children}
    </span>
  );
}

export function Avatar({
  name,
  src,
  className,
}: {
  name: string;
  src?: string | null;
  className?: string;
}) {
  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0])
    .join("")
    .toUpperCase();
  if (src) {
    // eslint-disable-next-line @next/next/no-img-element
    return (
      <img
        src={src}
        alt=""
        className={cn("h-10 w-10 shrink-0 rounded-full border border-border object-cover", className)}
      />
    );
  }
  return (
    <span
      aria-hidden="true"
      className={cn(
        "grid h-10 w-10 shrink-0 place-items-center rounded-full bg-primary-light text-xs font-bold text-teal-800 dark:text-teal-100",
        className
      )}
    >
      {initials || "?"}
    </span>
  );
}

/* -------------------------------------------------------------- page header */

export function PageHeader({
  title,
  description,
  actions,
  className,
}: {
  title: string;
  description?: string;
  actions?: React.ReactNode;
  className?: string;
}) {
  return (
    <header
      className={cn("no-print flex flex-wrap items-start justify-between gap-3", className)}
    >
      <div className="min-w-0">
        <h1 className="text-[26px] font-bold leading-tight tracking-tight text-on-surface">{title}</h1>
        {description && <p className="mt-1 max-w-2xl text-sm text-muted">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </header>
  );
}

/* --------------------------------------------------------------------- tabs */

export function Tabs<T extends string>({
  items,
  value,
  onChange,
  label,
  className,
}: {
  items: { value: T; label: string; icon?: LucideIcon; count?: number }[];
  value: T;
  onChange: (value: T) => void;
  label: string;
  className?: string;
}) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  function onKeyDown(e: React.KeyboardEvent, index: number) {
    if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
    e.preventDefault();
    const dir = e.key === "ArrowRight" ? 1 : -1;
    const nextIndex = (index + dir + items.length) % items.length;
    onChange(items[nextIndex].value);
    refs.current[nextIndex]?.focus();
  }
  return (
    <div
      role="tablist"
      aria-label={label}
      className={cn(
        "inline-flex max-w-full flex-wrap gap-1 rounded-lg border border-border bg-surface p-1 shadow-card",
        className
      )}
    >
      {items.map((item, i) => {
        const selected = item.value === value;
        const Icon = item.icon;
        return (
          <button
            key={item.value}
            ref={(el) => {
              refs.current[i] = el;
            }}
            type="button"
            role="tab"
            aria-selected={selected}
            tabIndex={selected ? 0 : -1}
            onClick={() => onChange(item.value)}
            onKeyDown={(e) => onKeyDown(e, i)}
            className={cn(
              "inline-flex min-h-11 items-center gap-2 rounded-md px-4 py-2 text-sm font-medium transition-[background-color,color,transform] duration-150 active:scale-[0.98]",
              selected
                ? "bg-primary text-primary-foreground shadow-sm"
                : "text-on-surface-v2 hover:bg-surface hover:text-on-surface"
            )}
          >
            {Icon && <Icon className="h-4 w-4" aria-hidden="true" />}
            {item.label}
            {item.count !== undefined && (
              <span
                className={cn(
                  "rounded-full px-1.5 text-xs font-semibold",
                  selected ? "bg-white/25" : "bg-surface text-muted"
                )}
              >
                {item.count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

/* -------------------------------------------------------------------- forms */

export function FormField({
  label,
  htmlFor,
  error,
  hint,
  required,
  className,
  children,
}: {
  label: string;
  htmlFor?: string;
  error?: string;
  hint?: string;
  required?: boolean;
  className?: string;
  children: React.ReactNode;
}) {
  const autoId = useId();
  const id = htmlFor ?? autoId;
  const describedBy = [hint ? `${id}-hint` : null, error ? `${id}-error` : null]
    .filter(Boolean)
    .join(" ");
  const isControl =
    React.isValidElement(children) &&
    (typeof children.type !== "string" ||
      ["input", "select", "textarea"].includes(children.type));
  const control = isControl
    ? React.cloneElement(children as React.ReactElement<Record<string, unknown>>, {
        id: ((children as React.ReactElement).props as { id?: string }).id ?? id,
        "aria-invalid": error ? true : undefined,
        "aria-describedby": describedBy || undefined,
        required: required || ((children as React.ReactElement).props as { required?: boolean }).required,
      })
    : children;
  return (
    <div className={cn("space-y-1.5", className)}>
      <label htmlFor={id} className="block text-[13px] font-semibold text-on-surface-v2">
        {label}
        {required && (
          <span className="ml-1 text-rose-600 dark:text-rose-400" aria-hidden="true">
            *
          </span>
        )}
      </label>
      {control}
      {hint && !error && (
        <p id={`${id}-hint`} className="text-xs text-muted">
          {hint}
        </p>
      )}
      {error && (
        <p id={`${id}-error`} role="alert" className="text-xs font-medium text-rose-700 dark:text-rose-300">
          {error}
        </p>
      )}
    </div>
  );
}

/** Legacy name — same component, label is now associated with the control. */
export const Field = FormField;

export function Input(props: React.InputHTMLAttributes<HTMLInputElement>) {
  return <input {...props} className={cn(INPUT, props.className)} />;
}
export function Select(props: React.SelectHTMLAttributes<HTMLSelectElement>) {
  return <select {...props} className={cn(INPUT, "pr-9", props.className)} />;
}
export function Textarea(props: React.TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea {...props} className={cn(INPUT, props.className)} />;
}

/* -------------------------------------------------------------------- modal */

export function Modal({
  open,
  onClose,
  title,
  children,
  wide,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
  wide?: boolean;
}) {
  const panelRef = useRef<HTMLDivElement>(null);
  const previousActiveElement = useRef<HTMLElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) return;
    previousActiveElement.current = document.activeElement as HTMLElement;
    panelRef.current?.focus();
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCloseRef.current();
      if (e.key === "Tab" && panelRef.current) {
        const focusable = [...panelRef.current.querySelectorAll<HTMLElement>(
          'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
        )].filter((el) => el.offsetParent !== null);
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (e.shiftKey && (document.activeElement === first || document.activeElement === panelRef.current)) {
          e.preventDefault();
          last?.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first?.focus();
        }
      }
    };
    document.addEventListener("keydown", handleKeyDown);
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      document.body.style.overflow = "";
      previousActiveElement.current?.focus();
    };
  }, [open]);

  if (!open) return null;
  return (
    <div className="no-print fixed inset-0 z-[90] flex items-end justify-center p-0 sm:items-center sm:p-4">
      <div className="absolute inset-0 bg-black/50 backdrop-blur-[2px]" onClick={onClose} />
      <div
        ref={panelRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={cn(
          "page-enter relative z-10 max-h-[92dvh] w-full overflow-y-auto rounded-t-2xl border border-border bg-surface p-5 shadow-lg outline-none sm:rounded-xl sm:p-6",
          wide ? "max-w-2xl" : "max-w-md"
        )}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-4 flex items-center justify-between gap-3">
          <h2 className="text-base font-bold tracking-tight text-on-surface">{title}</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close dialog"
            className="grid h-11 w-11 shrink-0 place-items-center rounded-full text-muted transition-colors hover:bg-surface-muted hover:text-on-surface"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

/** True only after client hydration; use to disable actions that would be dead pre-hydration. */
export function useHydrated() {
  const [hydrated, setHydrated] = useState(false);
  useEffect(() => { setHydrated(true); }, []);
  return hydrated;
}

/* ------------------------------------------------------- alerts and toasts */

const TONE_STYLES: Record<string, string> = {
  error:
    "text-rose-800 bg-rose-50 border-rose-200 dark:text-rose-200 dark:bg-rose-950/60 dark:border-rose-800",
  success:
    "text-emerald-800 bg-emerald-50 border-emerald-200 dark:text-emerald-200 dark:bg-emerald-950/60 dark:border-emerald-800",
  warning:
    "text-amber-800 bg-amber-50 border-amber-200 dark:text-amber-200 dark:bg-amber-950/60 dark:border-amber-800",
  info: "text-teal-900 bg-teal-50 border-teal-200 dark:text-teal-100 dark:bg-teal-950/60 dark:border-teal-800",
};
const TONE_ICONS: Record<string, LucideIcon> = {
  error: CircleAlert,
  success: CircleCheck,
  warning: TriangleAlert,
  info: Info,
};

export function Alert({
  message,
  type = "error",
  className,
}: {
  message: string;
  type?: "error" | "success" | "warning" | "info";
  className?: string;
}) {
  const Icon = TONE_ICONS[type];
  return (
    <p
      role={type === "error" ? "alert" : "status"}
      className={cn(
        "flex items-start gap-2.5 rounded-md border px-3.5 py-3 text-sm",
        TONE_STYLES[type],
        className
      )}
    >
      <Icon className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      <span>{message}</span>
    </p>
  );
}

export function Toast({
  message,
  type = "success",
  onClose,
  duration = 5000,
}: {
  message: string;
  type?: "success" | "error" | "warning" | "info";
  onClose?: () => void;
  duration?: number;
}) {
  useEffect(() => {
    if (!onClose || !duration) return;
    const t = window.setTimeout(onClose, duration);
    return () => window.clearTimeout(t);
  }, [onClose, duration]);
  const Icon = TONE_ICONS[type];
  return (
    <div
      role="status"
      className={cn(
        "no-print fixed bottom-4 left-1/2 z-[100] flex w-[calc(100%-2rem)] max-w-md -translate-x-1/2 items-start gap-2.5 rounded-lg border px-4 py-3 shadow-lg sm:left-auto sm:right-4 sm:translate-x-0",
        TONE_STYLES[type]
      )}
    >
      <Icon className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
      <p className="flex-1 text-sm font-medium">{message}</p>
      {onClose && (
        <button
          type="button"
          onClick={onClose}
          aria-label="Dismiss notification"
          className="-mr-1 grid h-8 w-8 shrink-0 place-items-center rounded-full hover:bg-black/5 dark:hover:bg-white/10"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      )}
    </div>
  );
}

/* ------------------------------------------------------------- stat / empty */

/** Legacy Material Symbol names still passed by older pages → Lucide. */
const LEGACY_ICONS: Record<string, LucideIcon> = {
  group: Users,
  groups: Users,
  person: User,
  person_off: Inbox,
  badge: BadgeCheck,
  payments: Wallet,
  pending: Clock,
  error: CircleAlert,
  event_available: CalendarCheck,
  event_note: CalendarDays,
  school: GraduationCap,
};

function resolveIcon(icon: string | LucideIcon | React.ReactNode): React.ReactNode {
  if (typeof icon === "string") {
    const Icon = LEGACY_ICONS[icon] ?? Inbox;
    return <Icon className="h-5 w-5" aria-hidden="true" />;
  }
  if (typeof icon === "function" || (typeof icon === "object" && icon !== null && "render" in icon)) {
    const Icon = icon as LucideIcon;
    return <Icon className="h-5 w-5" aria-hidden="true" />;
  }
  return icon;
}

export function StatCard({
  icon,
  label,
  value,
  sub,
  delta,
  tone = "primary",
  className,
}: {
  icon: string | LucideIcon | React.ReactNode;
  label: string;
  value: string;
  sub?: string;
  delta?: string;
  tone?: "primary" | "success" | "warning" | "error" | "info" | "neutral";
  className?: string;
}) {
  const toneCls: Record<string, string> = {
    primary: "bg-teal-100 text-teal-800 dark:bg-teal-950 dark:text-teal-200",
    success: "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200",
    warning: "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-200",
    error: "bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-200",
    info: "bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-200",
    neutral: "bg-surface-muted text-on-surface-v2",
  };
  return (
    <div className={cn(CARD, "flex flex-col gap-3 p-5", className)}>
      <div className={cn("grid h-11 w-11 place-items-center rounded-xl", toneCls[tone])}>
        {resolveIcon(icon)}
      </div>
      <div className="min-w-0">
        <p className="text-sm text-muted">{label}</p>
        <p className="mt-0.5 truncate text-[28px] font-bold leading-tight tracking-tight text-on-surface">
          {value}
        </p>
        {(delta || sub) && (
          <p className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted">
            {delta && (
              <span className="rounded-full bg-emerald-100 px-1.5 py-0.5 font-semibold text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200">
                {delta}
              </span>
            )}
            {sub && (
              <span className="truncate" title={sub}>
                {sub}
              </span>
            )}
          </p>
        )}
      </div>
    </div>
  );
}

export function EmptyState({
  icon,
  title,
  description,
  action,
  className,
}: {
  icon?: string | LucideIcon | React.ReactNode;
  title: string;
  description?: string;
  action?: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        CARD,
        "flex flex-col items-center justify-center gap-2 px-6 py-12 text-center",
        className
      )}
    >
      <span className="grid h-14 w-14 place-items-center rounded-full bg-primary-light text-primary [&>svg]:h-7 [&>svg]:w-7">
        {resolveIcon(icon ?? Inbox)}
      </span>
      <p className="mt-1 font-semibold text-on-surface">{title}</p>
      {description && <p className="max-w-md text-sm text-muted">{description}</p>}
      {action && <div className="mt-3">{action}</div>}
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return (
    <div aria-hidden="true" className={cn("animate-pulse rounded-md bg-skeleton", className)} />
  );
}

export function SkeletonCards({ count = 4 }: { count?: number }) {
  return (
    <div role="status" aria-label="Loading" className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
      {Array.from({ length: count }).map((_, i) => (
        <div key={i} className={cn(CARD, "space-y-3 p-5")}>
          <Skeleton className="h-11 w-11" />
          <Skeleton className="h-4 w-24" />
          <Skeleton className="h-8 w-20" />
        </div>
      ))}
    </div>
  );
}

/* -------------------------------------------------------------------- table */

export type DataTableColumn = {
  key: string;
  header: string;
  align?: "left" | "right" | "center";
  className?: string;
  /** Hide the column label in the mobile card transform (e.g. actions). */
  hideLabelOnMobile?: boolean;
};
export type DataTableRow = {
  key: string;
  cells: Record<string, React.ReactNode>;
  className?: string;
};

/**
 * Two modes:
 * - columns + rows: sticky header, empty state, and rows become labelled
 *   cards on phones (see .data-table in globals.css).
 * - children: legacy free-form <thead>/<tbody> passthrough.
 */
export function DataTable({
  columns,
  rows,
  empty,
  caption,
  className,
  children,
}: {
  columns?: DataTableColumn[];
  rows?: DataTableRow[];
  empty?: React.ReactNode;
  caption?: string;
  className?: string;
  children?: React.ReactNode;
}) {
  if (!columns || !rows) {
    return (
      <div className={cn("overflow-x-auto", className)}>
        <table className="data-table w-full min-w-full text-sm">{children}</table>
      </div>
    );
  }
  if (rows.length === 0 && empty) return <>{empty}</>;
  const align = (a?: string) =>
    a === "right" ? "text-right" : a === "center" ? "text-center" : "text-left";
  return (
    <div className={cn("overflow-x-auto rounded-lg border border-border bg-surface shadow-card", className)}>
      <table className="data-table w-full text-sm">
        {caption && <caption className="sr-only">{caption}</caption>}
        <thead className="sticky top-0 z-10 bg-surface-muted">
          <tr>
            {columns.map((col) => (
              <th
                key={col.key}
                scope="col"
                className={cn(
                  "whitespace-nowrap px-4 py-3 text-xs font-semibold uppercase tracking-wide text-muted",
                  align(col.align),
                  col.className
                )}
              >
                {col.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr
              key={row.key}
              className={cn(
                "border-t border-border transition-colors even:bg-surface-muted/40 hover:bg-primary-light/30",
                row.className
              )}
            >
              {columns.map((col) => (
                <td
                  key={col.key}
                  data-label={col.hideLabelOnMobile ? "" : col.header}
                  className={cn("px-4 py-3.5 align-middle text-on-surface-v2", align(col.align), col.className)}
                >
                  {row.cells[col.key]}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function TableHeader({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <thead className={cn("sticky top-0 bg-surface-muted text-left text-xs uppercase tracking-wide text-muted", className)}>
      <tr>{children}</tr>
    </thead>
  );
}
export function TableRow({ children, className }: { children: React.ReactNode; className?: string }) {
  return <tr className={cn("border-t border-border transition-colors hover:bg-surface-muted/60", className)}>{children}</tr>;
}
export function TableCell({
  children,
  className,
  label,
}: {
  children: React.ReactNode;
  className?: string;
  label?: string;
}) {
  return (
    <td data-label={label ?? ""} className={cn("px-4 py-3.5 text-on-surface-v2", className)}>
      {children}
    </td>
  );
}

/* -------------------------------------------------------------- photo upload */

export function PhotoUpload({
  value,
  onFile,
  alt,
}: {
  value: string;
  onFile: (file: File) => Promise<string>;
  alt?: string;
}) {
  const [uploading, setUploading] = useState(false);
  const [localUrl, setLocalUrl] = useState("");
  const [error, setError] = useState("");

  async function onChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setError("");
    if (!file.type.startsWith("image/")) {
      setError("Please choose an image file.");
      e.target.value = "";
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      setError("Photo is over 2MB — please pick a smaller image.");
      e.target.value = "";
      return;
    }
    setUploading(true);
    setLocalUrl(URL.createObjectURL(file));
    const timer = window.setTimeout(() => {
      setUploading(false);
      setError("Upload timed out — check your connection and try again.");
    }, 30000);
    try {
      const url = await onFile(file);
      window.clearTimeout(timer);
      setLocalUrl(url);
    } catch (err) {
      console.error("photo upload failed:", err);
      setError("Upload failed — check your connection and try again.");
    } finally {
      window.clearTimeout(timer);
      setUploading(false);
      e.target.value = "";
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-3">
      {localUrl || value ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={localUrl || value}
          alt={alt ?? "photo"}
          className="h-16 w-16 shrink-0 rounded-full border border-border bg-surface-muted object-cover"
        />
      ) : (
        <span className="grid h-16 w-16 shrink-0 place-items-center rounded-full border border-dashed border-border bg-surface-muted text-muted">
          <User className="h-7 w-7" aria-hidden="true" />
        </span>
      )}
      <label className="flex min-h-11 flex-1 cursor-pointer items-center justify-center gap-2 rounded-md border border-dashed border-border bg-surface-muted px-3 py-2.5 text-sm text-on-surface-v2 transition-colors hover:border-border-hover">
        {uploading ? (
          <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />
        ) : (
          <Upload className="h-4 w-4" aria-hidden="true" />
        )}
        {uploading ? "Uploading…" : localUrl || value ? "Change photo" : "Upload photo"}
        <input type="file" accept="image/*" className="sr-only" onChange={onChange} />
      </label>
      {error && (
        <span role="alert" className="w-full text-xs font-medium text-rose-700 dark:text-rose-300">
          {error}
        </span>
      )}
    </div>
  );
}

/* ------------------------------------------------------------ legacy aliases */

export const GlassCard = Card;
export const GlassButton = Button;

/* -------------------------------------------------------------------- grades */

export function GradePill({ pct }: { pct: number }) {
  if (pct >= 90) return <StatusPill tone="success">A+</StatusPill>;
  if (pct >= 75) return <StatusPill tone="primary">A</StatusPill>;
  if (pct >= 60) return <StatusPill tone="warning">B</StatusPill>;
  if (pct >= 40) return <StatusPill tone="neutral">C</StatusPill>;
  return <StatusPill tone="error">F</StatusPill>;
}

export const GRADE_BANDS = [
  { grade: "A+", min: 90, max: 100, gpa: 4.0 },
  { grade: "A", min: 85, max: 89, gpa: 3.7 },
  { grade: "B+", min: 80, max: 84, gpa: 3.3 },
  { grade: "B", min: 75, max: 79, gpa: 3.0 },
  { grade: "C+", min: 70, max: 74, gpa: 2.7 },
  { grade: "C", min: 65, max: 69, gpa: 2.3 },
  { grade: "D", min: 60, max: 64, gpa: 1.0 },
  { grade: "F", min: 0, max: 59, gpa: 0.0 },
];

export function gradeFor(pct: number): string {
  const p = Number.isFinite(pct) ? Math.min(100, Math.max(0, pct)) : 0;
  const band = GRADE_BANDS.find((b) => p >= b.min);
  return band?.grade ?? "F";
}

export function gpaFor(pct: number): number {
  const p = Number.isFinite(pct) ? Math.min(100, Math.max(0, pct)) : 0;
  const band = GRADE_BANDS.find((b) => p >= b.min);
  return band?.gpa ?? 0.0;
}
