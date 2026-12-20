/** The app refuses to hand a number to the dialler during any simulation. */
export function emergencyCallTarget(number: string, practice: boolean): string | null {
  return !practice && /^[+]?\d{2,20}$/.test(number) ? `tel:${number}` : null;
}

export function requestEmergencyDial(number: string, practice: boolean, dial: (target: string) => void): boolean {
  const target = emergencyCallTarget(number, practice);
  if (!target) return false;
  dial(target);
  return true;
}
