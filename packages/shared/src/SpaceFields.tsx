"use client";
import { Select } from "./Select";
import type { Fields, Values } from "./spaces";

function formatFieldLabel(key: string): string {
  return key.replaceAll("_", " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

function formatOptionLabel(value: string): string {
  const spaced = value.replaceAll("_", " ");
  return spaced.length ? spaced.charAt(0).toUpperCase() + spaced.slice(1) : spaced;
}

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
        const label = formatFieldLabel(name);
        const required = typeof t !== "string" || !t.startsWith("?");
        const defaultValue = initial[name] ?? "";
        const className = "mt-1 w-full min-w-0 rounded-2xl border border-[var(--border-faint)] p-3 text-sm";
        const props = {
          name,
          required,
          defaultValue,
          className,
          onChange: (e: { target: { value: string } }) => change?.(name, e.target.value),
        };
        return (
          <label key={name} className="min-w-0 text-sm capitalize">
            {name.replaceAll("_", " ")}
            {typeof t !== "string" ? (
              <Select
                sizing="stretch"
                name={name}
                required={required}
                defaultValue={defaultValue}
                aria-label={label}
                className={`${className} font-normal normal-case`}
                onValueChange={(value) => change?.(name, value)}
              >
                <option value="">Choose</option>
                {t.map((x) => (
                  <option key={x} value={x}>
                    {formatOptionLabel(x)}
                  </option>
                ))}
              </Select>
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
