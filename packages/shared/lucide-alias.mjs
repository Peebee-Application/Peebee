import path from "node:path";

/**
 * Redirects `lucide-react` imports to Peebee's drop-in UiToolkit adapter so
 * all 767+ files obey Admin's icon library (Lucide / Phosphor 6 weights),
 * stroke width, and shape settings without rewriting source files.
 *
 * Leaves imports inside `lucide-adapter.tsx` itself untouched to avoid cycles.
 */
export function applyUiToolkitIconAlias(config, webpack) {
  if (!webpack?.NormalModuleReplacementPlugin) return config;
  const adapterPath = path.resolve(process.cwd(), "../../packages/shared/src/lucide-adapter.tsx");
  config.plugins = config.plugins ?? [];
  config.plugins.push(
    new webpack.NormalModuleReplacementPlugin(/^lucide-react$/, (resource) => {
      const ctx = resource.context || "";
      const issuer = resource.contextInfo?.issuer || "";
      // Never intercept the adapter itself or node_modules internals
      if (issuer && path.resolve(issuer) === adapterPath) return;
      if (ctx.includes("node_modules")) return;
      resource.request = adapterPath;
    }),
  );
  return config;
}
