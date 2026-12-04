import { Baby, Briefcase, CarFront, ChefHat, Compass, Dumbbell, GraduationCap, Hammer, HardHat, HeartPulse, House, Laptop, PartyPopper, Scissors, Shield, Shirt, SprayCan, Store, Tractor, Wrench, Zap, type LucideIcon } from "lucide-react";

/** The shared category list names icons in kebab-case; this maps them to components. */
const ICONS: Record<string, LucideIcon> = {
  baby: Baby, briefcase: Briefcase, "car-front": CarFront, "chef-hat": ChefHat, compass: Compass, dumbbell: Dumbbell, "graduation-cap": GraduationCap,
  hammer: Hammer, "hard-hat": HardHat, "heart-pulse": HeartPulse, house: House, laptop: Laptop, "party-popper": PartyPopper, scissors: Scissors,
  shield: Shield, shirt: Shirt, "spray-can": SprayCan, store: Store, tractor: Tractor, wrench: Wrench, zap: Zap,
};

export const hireIcon = (name: string): LucideIcon => ICONS[name] ?? Briefcase;
