import { fileURLToPath, URL } from "node:url";
import { tanstackRouter } from "@tanstack/router-plugin/vite";
import react from "@vitejs/plugin-react-swc";
import { defineConfig } from "vite";
import { nodePolyfills } from "vite-plugin-node-polyfills";
import topLevelAwait from "vite-plugin-top-level-await";
import tsconfigPaths from "vite-tsconfig-paths";
import { registerCloudStreamMiddlewares } from "./server/cloudStreamServer.mjs";

const isElectron = process.env.ELECTRON === "true";

function videoProbePlugin() {
  return {
    name: "vite-plugin-video-probe",
    configureServer(server) {
      registerCloudStreamMiddlewares(server.middlewares, {
        origin: "http://127.0.0.1:3000",
      });
    },
  };
}

export default defineConfig({
  plugins: [
    tsconfigPaths(),
    topLevelAwait(),
    nodePolyfills({
      process: true,
    }),
    tanstackRouter({
      target: "react",
      autoCodeSplitting: isElectron ? false : true,
    }),
    react(),
    videoProbePlugin(),
  ],
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
    },
  },

  define: {
    __APP_VERSION__: JSON.stringify(process.env.npm_package_version),
  },
  build: {
    outDir: "dist",
    rollupOptions: {
      output: {
        manualChunks: isElectron
          ? undefined
          : {
              hls: ["hls.js"],
              rxdb: ["rxdb", "rxjs"],
              nostr: ["nostr-tools"],
            },
      },
    },
    ...(isElectron && {
      rollupOptions: {
        external: ["electron"],
      },
    }),
    cssMinify: "lightningcss",
  },
  server: {
    host: "127.0.0.1",
    port: 3000,
    proxy: {
      "/google-proxy": {
        target: "https://www.googleapis.com",
        changeOrigin: true,
        secure: false,
        rewrite: (path) => path.replace(/^\/google-proxy/, ""),
      },
    },
  },
  base: isElectron ? "./" : "/",
});
