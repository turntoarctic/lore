import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import path from "node:path";
import { defineConfig } from "vite";

// 后端地址：默认 http://localhost:8173；
// 容器化 dev 时用环境变量 LORE_API_URL=http://backend:8000 覆盖。
const apiTarget = process.env.LORE_API_URL ?? "http://localhost:8173";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
  server: {
    proxy: {
      "/api": {
        target: apiTarget,
        changeOrigin: true,
      },
    },
  },
});
