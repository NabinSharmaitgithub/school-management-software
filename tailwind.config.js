const colors = require("tailwindcss/colors");

/** CSS-variable colour so a token flips with `.dark` (see app/globals.css). */
const v = (name) => `rgb(var(${name}) / <alpha-value>)`;

/**
 * A full default scale plus a DEFAULT, so both `bg-rose-50` and the legacy
 * bare `bg-rose/10` (used across older pages) compile. The previous config
 * replaced rose/amber/teal with single hex values, which silently deleted
 * every numbered shade (teal-50, rose-700, amber-100, …).
 */
const scale = (palette, defaultShade = 600) => ({ ...palette, DEFAULT: palette[defaultShade] });

/** @type {import('tailwindcss').Config} */
module.exports = {
  darkMode: "class",
  content: [
    "./app/**/*.{js,ts,jsx,tsx,mdx}",
    "./components/**/*.{js,ts,jsx,tsx,mdx}",
    "./lib/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      colors: {
        // Brand: deep teal #0F766E (= teal-700) with the full teal scale.
        primary: {
          ...colors.teal,
          DEFAULT: v("--primary"),
          hover: v("--primary-hover"),
          light: v("--primary-light"),
          foreground: v("--on-primary"),
        },
        secondary: { ...colors.teal, DEFAULT: colors.teal[500] },
        tertiary: { ...colors.violet, DEFAULT: colors.violet[500] },
        // Restored numbered scales (with DEFAULT for legacy bare usage).
        teal: scale(colors.teal, 600),
        rose: scale(colors.rose, 600),
        amber: scale(colors.amber, 500),
        emerald: scale(colors.emerald, 600),
        // Semantic status colours.
        danger: { ...colors.rose, DEFAULT: v("--danger") },
        error: { ...colors.rose, DEFAULT: v("--danger") },
        warning: { ...colors.amber, DEFAULT: v("--warning") },
        success: { ...colors.emerald, DEFAULT: v("--success") },
        info: { ...colors.teal, DEFAULT: v("--primary") },
        // Surfaces / text / borders — flip in dark mode via CSS variables.
        background: v("--background"),
        surface: {
          DEFAULT: v("--surface"),
          raised: v("--surface-raised"),
          muted: v("--surface-muted"),
        },
        "on-surface": v("--on-surface"),
        "on-surface-v2": v("--on-surface-v2"),
        foreground: v("--on-surface"),
        muted: v("--muted"),
        "muted-bg": v("--surface-muted"),
        border: { DEFAULT: v("--border"), hover: v("--border-hover") },
        skeleton: "var(--skeleton)",
        /**
         * Slate is remapped onto the same variables: older pages use
         * text-slate-900 / bg-slate-50 / border-slate-200 as their
         * text/surface/border tokens, so flipping the scale is what makes
         * those pages readable in dark mode without editing every file.
         * Printable documents opt out via `.print-doc` (globals.css), which
         * re-pins these variables to the light values. New code should use
         * surface / on-surface / muted / border instead of slate.
         */
        slate: {
          50: v("--slate-50"),
          100: v("--slate-100"),
          200: v("--slate-200"),
          300: v("--slate-300"),
          400: v("--slate-400"),
          500: v("--slate-500"),
          600: v("--slate-600"),
          700: v("--slate-700"),
          800: v("--slate-800"),
          900: v("--slate-900"),
          950: v("--slate-900"),
        },
      },
      borderRadius: {
        none: "0",
        sm: "0.5rem",
        DEFAULT: "0.75rem",
        md: "0.75rem",
        lg: "1rem", // 16px card radius from the approved mockups
        xl: "1.25rem",
        "2xl": "1.5rem",
        "3xl": "1.875rem",
        full: "9999px",
      },
      fontFamily: {
        sans: ["Inter", "ui-sans-system", "system-ui", "sans-serif"],
        headline: ["Inter", "ui-sans-system", "system-ui", "sans-serif"],
        display: ["Inter", "ui-sans-system", "system-ui", "sans-serif"],
        body: ["Inter", "ui-sans-system", "system-ui", "sans-serif"],
        label: ["Inter", "ui-sans-system", "system-ui", "sans-serif"],
      },
      boxShadow: {
        sm: "0 1px 2px 0 rgb(15 23 42 / 0.05)",
        DEFAULT: "0 1px 3px 0 rgb(15 23 42 / 0.08), 0 1px 2px -1px rgb(15 23 42 / 0.08)",
        md: "0 4px 12px -2px rgb(15 23 42 / 0.10), 0 2px 4px -2px rgb(15 23 42 / 0.08)",
        lg: "0 16px 32px -12px rgb(15 23 42 / 0.18), 0 4px 8px -4px rgb(15 23 42 / 0.10)",
        card: "0 1px 3px 0 rgb(15 23 42 / 0.06), 0 1px 2px -1px rgb(15 23 42 / 0.06)",
        input:
          "0px 2px 3px -1px rgba(0, 0, 0, 0.1), 0px 1px 0px 0px rgba(25, 28, 33, 0.02), 0px 0px 0px 1px rgba(25, 28, 33, 0.08)",
      },
      animation: {
        ripple: "ripple 2s ease infinite",
        orbit: "orbit calc(var(--duration) * 1s) linear infinite",
      },
      keyframes: {
        ripple: {
          "0%, 100%": { transform: "translate(-50%, -50%) scale(1)" },
          "50%": { transform: "translate(-50%, -50%) scale(0.9)" },
        },
        orbit: {
          "0%": { transform: "rotate(0deg) translateY(calc(var(--radius) * 1px)) rotate(0deg)" },
          "100%": { transform: "rotate(360deg) translateY(calc(var(--radius) * 1px)) rotate(-360deg)" },
        },
      },
    },
  },
  plugins: [],
};
