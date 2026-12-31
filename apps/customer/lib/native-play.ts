/** Returns true inside the Play-distributed Android Capacitor shell.
 * Used to ensure digital goods never display non-Play (wallet/MoMo/card) checkout
 * or external payment steering links inside Google Play builds. */
export function isPlayAndroidApp(): boolean {
  if (typeof window === "undefined") return false;
  const native = window as unknown as {
    Capacitor?: { getPlatform?: () => string; isNativePlatform?: () => boolean };
  };
  return native.Capacitor?.getPlatform?.() === "android" && native.Capacitor?.isNativePlatform?.() === true;
}
