import { defineConfig } from "vite"
import react from "@vitejs/plugin-react"

export default defineConfig({
  plugins: [react()],
  base: "/paopao/",
  server: {
    port: 5173,
    proxy: {
      "/paopao/api": {
        target: "http://127.0.0.1:8787",
        rewrite: (path) => path.replace(/^\/paopao/, "")
      },
      "/api": "http://127.0.0.1:8787"
    }
  },
  build: {
    outDir: "../server/dist/public",
    emptyOutDir: true
  }
})
