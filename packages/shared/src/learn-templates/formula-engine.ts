/**
 * Deterministic, bounded formula engine for Template 22 (Variable Explorer).
 * Never executes arbitrary strings or AI-generated JavaScript.
 */

import type { SafeFormulaPreset, VariableExplorerData } from "./types.js";

export interface FormulaEvaluation {
  primary: number;
  secondary?: number;
  series: { x: number; y: number }[];
}

export function clampParam(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, value));
}

export function evaluatePreset(
  preset: SafeFormulaPreset,
  values: Record<string, number>,
  xAxisParamId: string,
  xMin: number,
  xMax: number,
  sampleCount = 13,
): FormulaEvaluation {
  const safeCount = Math.max(5, Math.min(25, Math.round(sampleCount)));

  const compute = (v: Record<string, number>): { primary: number; secondary?: number } => {
    switch (preset) {
      case "ohms_law": {
        const voltage = Math.max(0.1, v.voltage ?? 12);
        const resistance = Math.max(0.5, v.resistance ?? 10);
        const current = voltage / resistance;
        const power = voltage * current;
        return { primary: Number(current.toFixed(3)), secondary: Number(power.toFixed(2)) };
      }
      case "linear_slope": {
        const m = v.slope ?? 2;
        const x = v.x ?? 4;
        const b = v.intercept ?? 1;
        return { primary: Number((m * x + b).toFixed(2)) };
      }
      case "projectile_range": {
        const speed = Math.max(1, v.speed ?? 20);
        const angleDeg = clampParam(v.angle ?? 45, 5, 85);
        const g = 9.81;
        const rad = (angleDeg * Math.PI) / 180;
        const range = (speed * speed * Math.sin(2 * rad)) / g;
        const maxHeight = (speed * speed * Math.sin(rad) * Math.sin(rad)) / (2 * g);
        return { primary: Number(range.toFixed(2)), secondary: Number(maxHeight.toFixed(2)) };
      }
      case "compound_growth": {
        const principal = Math.max(1, v.principal ?? 100000);
        const ratePct = clampParam(v.rate ?? 10, 0, 50);
        const years = clampParam(v.years ?? 5, 1, 30);
        const amount = principal * Math.pow(1 + ratePct / 100, years);
        return {
          primary: Number(amount.toFixed(0)),
          secondary: Number((amount - principal).toFixed(0)),
        };
      }
    }
  };

  const currentResult = compute(values);
  const series: { x: number; y: number }[] = [];
  const span = Math.max(0.0001, xMax - xMin);

  for (let i = 0; i < safeCount; i++) {
    const x = Number((xMin + (span * i) / (safeCount - 1)).toFixed(2));
    const point = compute({ ...values, [xAxisParamId]: x });
    series.push({ x, y: point.primary });
  }

  return {
    primary: currentResult.primary,
    secondary: currentResult.secondary,
    series,
  };
}

export function getInitialParamValues(data: VariableExplorerData): Record<string, number> {
  const out: Record<string, number> = {};
  for (const param of data.parameters) {
    out[param.id] = clampParam(param.defaultValue, param.min, param.max);
  }
  return out;
}
