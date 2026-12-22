import { Baby, Cake, Flower2, Gift, GraduationCap, Heart, PartyPopper, Sparkles } from "lucide-react";

// Generic occasion art only. Never infer or expose a private event's photos.
const covers = {
  birthday: {icon:Cake, art:"birthday"},
  wedding: {icon:Heart, art:"wedding"},
  anniversary: {icon:Heart, art:"anniversary"},
  graduation: {icon:GraduationCap, art:"graduation"},
  baby_shower: {icon:Baby, art:"baby_shower"},
  retirement: {icon:Gift, art:"retirement"},
  memorial: {icon:Flower2, art:"memorial"},
  other: {icon:PartyPopper, art:"other"},
} as const;

export function CelebrationCover({occasion}:{occasion:string}) {
  const cover = Object.prototype.hasOwnProperty.call(covers,occasion) ? covers[occasion as keyof typeof covers] : covers.other;
  const Icon=cover.icon;
  return <div className="celebration-cover" data-occasion={cover.art} aria-hidden="true">
    <div className="celebration-cover-art"><Sparkles className="celebration-cover-spark" size={28}/><Icon className="celebration-cover-icon" size={66} strokeWidth={1.4}/></div>
  </div>;
}
