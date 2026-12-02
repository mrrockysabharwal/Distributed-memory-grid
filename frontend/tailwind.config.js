/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{js,jsx}"],
  theme: {
    extend: {
      colors: {
        dmg: {
          page: "rgb(var(--dmg-page) / <alpha-value>)",
          surface: "rgb(var(--dmg-surface) / <alpha-value>)",
          "surface-alt": "rgb(var(--dmg-surface-alt) / <alpha-value>)",
          text: "rgb(var(--dmg-text) / <alpha-value>)",
          muted: "rgb(var(--dmg-muted) / <alpha-value>)",
          subtle: "rgb(var(--dmg-subtle) / <alpha-value>)",
          line: "rgb(var(--dmg-line) / <alpha-value>)",
          accent: "rgb(var(--dmg-accent) / <alpha-value>)",
          "accent-hover": "rgb(var(--dmg-accent-hover) / <alpha-value>)",
          "accent-soft": "rgb(var(--dmg-accent-soft) / <alpha-value>)",
          "accent-text": "rgb(var(--dmg-accent-text) / <alpha-value>)",
          glow: "rgb(var(--dmg-glow) / <alpha-value>)",
          indicator: "rgb(var(--dmg-indicator) / <alpha-value>)",
        },
      },
      fontFamily: {
        sans: [
          "Plus Jakarta Sans",
          "Segoe UI Variable",
          "Inter",
          "ui-sans-serif",
          "system-ui",
          "sans-serif",
        ],
        display: [
          "Space Grotesk",
          "Plus Jakarta Sans",
          "Segoe UI Variable Display",
          "sans-serif",
        ],
        mono: [
          "JetBrains Mono",
          "ui-monospace",
          "SFMono-Regular",
          "Menlo",
          "monospace",
        ],
      },
    },
  },
  plugins: [],
};
