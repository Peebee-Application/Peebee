/** Used until the customer's admin settings have arrived, including older APIs. */
export const DEFAULT_CLIENT_READ_TIMEOUT_SECONDS = 15;

export function clientReadTimeoutSeconds(value: unknown): number {
  return typeof value === "number" && Number.isInteger(value) && value >= 2 && value <= 120
    ? value : DEFAULT_CLIENT_READ_TIMEOUT_SECONDS;
}
