import type { ComponentType, CSSProperties } from "react";

export interface RideIconProps {
  className?: string;
  size?: number | string;
  /** Accepted for drop-in compatibility with LucideIcon slots. */
  strokeWidth?: number;
  "aria-hidden"?: boolean;
}

export type RideIconComponent = ComponentType<RideIconProps>;

function makeRideIcon(src: string, displayName: string): RideIconComponent {
  function RideIcon({ className, size, "aria-hidden": ariaHidden = true }: RideIconProps) {
    const style = {
      "--ride-icon": `url("${src}")`,
      ...(size != null ? { width: size, height: size } : null),
    } as CSSProperties;
    return (
      <span
        aria-hidden={ariaHidden}
        className={className ? `ride-png-icon ${className}` : "ride-png-icon"}
        style={style}
      />
    );
  }
  RideIcon.displayName = displayName;
  return RideIcon;
}

export const BodaIcon = makeRideIcon("/icons/ride/motorcycle.png", "BodaIcon");
export const BicycleIcon = makeRideIcon("/icons/ride/bicycle.png", "BicycleIcon");
export const CarStandardIcon = makeRideIcon("/icons/ride/car-standard.png", "CarStandardIcon");
export const CarLargeIcon = makeRideIcon("/icons/ride/car-large.png", "CarLargeIcon");
export const CarComfortIcon = makeRideIcon("/icons/ride/car-comfort.png", "CarComfortIcon");
export const SmallCarIcon = makeRideIcon("/icons/ride/small-car.png", "SmallCarIcon");
export const MovePickupIcon = makeRideIcon("/icons/ride/move-pickup.png", "MovePickupIcon");
export const MoveTruckIcon = makeRideIcon("/icons/ride/move-truck.png", "MoveTruckIcon");
export const VipIcon = makeRideIcon("/icons/ride/vip.png", "VipIcon");
export const RideshareIcon = makeRideIcon("/icons/ride/rideshare.png", "RideshareIcon");
export const SelfdriveIcon = makeRideIcon("/icons/ride/self-drive.png", "SelfdriveIcon");
export const TaxipressIcon = makeRideIcon("/icons/ride/taxipress.png", "TaxipressIcon");
export const ParcelIcon = makeRideIcon("/icons/ride/parcel.png", "ParcelIcon");
