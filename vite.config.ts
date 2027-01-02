import { fileURLToPath, URL } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { unstable_readConfig } from "wrangler";

export default defineConfig(({ mode }) => {
  const wranglerConfig = unstable_readConfig({
    env: mode === "staging" ? "staging" : undefined,
  });
  const configuredValue =
    process.env.VITE_TWO_FACTOR_ENABLED ??
    String(wranglerConfig.vars?.TWO_FACTOR_ENABLED ?? "false");
  return {
    plugins: [react(), tailwindcss()],
    resolve: {
      alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
    },
    define: {
      "import.meta.env.VITE_TWO_FACTOR_ENABLED":
        JSON.stringify(configuredValue),
    },
  };
});
