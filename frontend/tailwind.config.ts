import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      fontFamily: {
        sans: [
          "Plus Jakarta Sans",
          "Cairo",
          "Segoe UI",
          "system-ui",
          "sans-serif",
        ],
        arabic: ["Cairo", "Plus Jakarta Sans", "Tahoma", "system-ui", "sans-serif"],
      },
      colors: {
        sidebar: {
          top: "#0B1F24",
          bottom: "#102B31",
        },
        canvas: {
          start: "#EDF4F8",
          end: "#F5F9FC",
        },
      },
      boxShadow: {
        "eco-card":
          "0 14px 34px -12px rgba(15, 38, 46, 0.12), 0 4px 10px -2px rgba(15, 38, 46, 0.06), inset 0 1px 0 rgba(255, 255, 255, 0.92)",
        "eco-card-hover":
          "0 22px 42px -12px rgba(15, 38, 46, 0.17), 0 8px 16px -4px rgba(15, 38, 46, 0.08), inset 0 1px 0 rgba(255, 255, 255, 0.96)",
        "eco-btn":
          "0 10px 22px -8px rgba(15, 38, 46, 0.25), inset 0 1px 0 rgba(255, 255, 255, 0.5)",
      },
    },
  },
  plugins: [],
};

export default config;
