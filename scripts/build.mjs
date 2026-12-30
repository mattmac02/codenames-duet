// Rebuild assets/app.js and assets/app.css from src/.
// Deploying to GitHub Pages needs no build step: the built assets are
// committed and the workflow publishes the folder as-is. Run this only
// after changing src/:  bun install && bun run build
import tailwindPlugin from "bun-plugin-tailwind";

const result = await Bun.build({
  entrypoints: ["src/main.tsx"],
  outdir: "assets",
  naming: { entry: "app.[ext]", asset: "[name].[ext]" },
  target: "browser",
  format: "iife",
  minify: true,
  define: { "process.env.NODE_ENV": '"production"' },
  // Font files are committed under assets/fonts/ and referenced
  // relative to assets/app.css; keep the bundler from resolving them.
  external: ["fonts/*.woff2"],
  plugins: [tailwindPlugin],
});
if (!result.success) {
  for (const log of result.logs) console.error(log);
  process.exit(1);
}
console.log("built", result.outputs.map((o) => o.path).join(", "));
