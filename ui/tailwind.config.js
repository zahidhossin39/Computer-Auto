/** @type {import('tailwindcss').Config} */
export default {
  darkMode: "class",
  content: ["./index.html", "./src/**/*.{js,ts,jsx,tsx}"],
  theme: {
    extend: {
      fontFamily: {
        sans: [
          "Inter",
          "Plus Jakarta Sans",
          "Segoe UI",
          "system-ui",
          "sans-serif",
        ],
        mono: ["JetBrains Mono", "Cascadia Code", "Consolas", "monospace"],
        display: ["Bagel Fat One", "Rubik", "sans-serif"],
        body: ["Rubik", "Segoe UI", "system-ui", "sans-serif"],
        till: ["Courier Prime", "Consolas", "monospace"],
      },
      colors: {
        wall: "var(--wall)",
        counter: "var(--counter)",
        paper: "var(--paper)",
        ink: "var(--ink)",
        "ink-soft": "var(--ink-soft)",
        line: "var(--line)",
        mint: "var(--mint)",
        "mint-deep": "var(--mint-deep)",
        gum: "var(--gum)",
        "gum-deep": "var(--gum-deep)",
        butter: "var(--butter)",
        "butter-deep": "var(--butter-deep)",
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
