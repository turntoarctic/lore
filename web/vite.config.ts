/// <reference types="node" />
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import path from "node:path";
import { defineConfig } from "vite";

// 后端地址（FastAPI）：默认 http://127.0.0.1:8001；容器化 dev 时用环境变量
// LORE_API_URL（compose 的变量名）覆盖。前端代码一律使用同源相对路径
// /api/*、/ws/*、/files/*，由 dev proxy（或生产环境 nginx）转发到后端。
const apiTarget = process.env.LORE_API_URL ?? "http://127.0.0.1:8001";

const backendProxy = {
  "/api": { target: apiTarget, changeOrigin: true },
  "/ws": { target: apiTarget, changeOrigin: true, ws: true },
  "/files": { target: apiTarget, changeOrigin: true },
};

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
  define: {
    "process.env.NODE_ENV": JSON.stringify(process.env.NODE_ENV ?? "production"),
  },
  server: {
    proxy: backendProxy,
  },
  preview: {
    proxy: backendProxy,
  },
});
