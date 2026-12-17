"use client";
import type { Fields, Values } from "./spaces";
export function SpaceFields({
  fields,
  initial = {},
  change,
}: {
  fields: Fields;
  initial?: Values;
  change?: (key: string, value: string) => void;
}) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {Object.entries(fields).map(([name, t]) => {
        const props = {
          name,
          required: typeof t !== "string" || !t.startsWith("?"),
          defaultValue: initial[name] ?? "",
          className: "mt-1 w-full min-w-0 rounded-xl border border-[var(--border-faint)] p-3 text-sm",
          onChange: (e: { target: { value: string } }) => change?.(name, e.target.value),
        };
        return (
          <label key={name} className="min-w-0 text-sm capitalize">
            {name.replaceAll("_", " ")}
            {typeof t !== "string" ? (
              <select {...props}>
                <option value="">Choose</option>
                {t.map((x) => (
                  <option key={x} value={x}>
                    {x.replaceAll("_", " ")}
                  </option>
                ))}
              </select>
            ) : t === "textarea" ? (
              <textarea {...props} />
            ) : (
              <input
                {...props}
                type={
                  ["positive", "decimal", "number"].includes(t)
                    ? "number"
                    : ["email", "tel"].includes(t)
                      ? t
                      : "text"
                }
                step={t === "decimal" ? "any" : undefined}
                min={t === "positive" ? 1 : t === "number" ? 0 : undefined}
                placeholder={t.length > 9 ? t.replace("?", "") : undefined}
              />
            )}
          </label>
        );
      })}
    </div>
  );
}
