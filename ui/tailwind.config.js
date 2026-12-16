/** @type {import('tailwindcss').Config} */
export default {
  darkMode: "class",
  content: ["./index.html", "./src/**/*.{js,ts,jsx,tsx}"],
  theme: {
    extend: {
      fontFamily: {
        sans: [
          "Nunito Variable",
          "Inter",
          "Segoe UI",
          "system-ui",
          "sans-serif",
        ],
        mono: ["JetBrains Mono", "Cascadia Code", "Consolas", "monospace"],
        display: ["Fraunces Variable", "Georgia", "serif"],
      },
      colors: {
        canvas: "var(--canvas)",
        side: "var(--side)",
        card: "var(--card)",
        ink: "var(--ink)",
        "ink-soft": "var(--ink-soft)",
        "on-ink": "var(--on-ink)",
        line: "var(--line)",
        accent: "var(--accent)",
        sage: "var(--sage)",
        "sage-soft": "var(--sage-soft)",
        lilac: "var(--lilac)",
        "lilac-ink": "var(--lilac-ink)",
        butter: "var(--butter)",
        "butter-ink": "var(--butter-ink)",
        danger: "var(--danger)",
      },
      animation: {
        "pulse-slow": "pulse 3s cubic-bezier(0.4, 0, 0.6, 1) infinite",
        float: "float 4s ease-in-out infinite",
      },
      keyframes: {
        float: {
          "0%, 100%": { transform: "translateY(0px)" },
          "50%": { transform: "translateY(-6px)" },
        },
      },
    },
  },
  plugins: [],
};
