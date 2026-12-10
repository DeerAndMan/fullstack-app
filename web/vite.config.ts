import { cp, mkdir } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import manifest from "./package.json";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react-swc";
import tailwindcss from "@tailwindcss/vite";
import { version as reactVersion } from "react";

const viewerAssets = `vendor/zrimo-${manifest.dependencies["@zrimo/viewer"]}`;
const viewerPackage = dirname(dirname(fileURLToPath(import.meta.resolve("@zrimo/viewer"))));

export default defineConfig({
  plugins: [react(), tailwindcss(), {
    name: "zrimo-runtime-assets",
    async configResolved(config) {
      const destination = join(config.publicDir, viewerAssets);
      await mkdir(destination, { recursive: true });
      await Promise.all([
        ...["assets", "fonts", "workers"].map(dir =>
          cp(join(viewerPackage, "dist", dir), join(destination, dir), { recursive: true })),
        ...["LICENSE-MIT", "LICENSE-APACHE", "THIRD_PARTY_NOTICES.md"].map(file =>
          cp(join(viewerPackage, file), join(destination, file))),
      ]);
    },
  }],
  optimizeDeps: { exclude: ["@zrimo/viewer", "@silurus/ooxml"] },
  define: {
    "import.meta.env.ZRIMO_ASSETS": JSON.stringify(viewerAssets + "/"),
    __REACT_VERSION__: JSON.stringify(reactVersion),
  },
  resolve: {
    tsconfigPaths: true,
  },
  server: {
    port: 6565,
    open: true,
  },
});
