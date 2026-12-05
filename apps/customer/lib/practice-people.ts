/** AI-generated portraits of the fictional Hire samples; never assigned by a real person's name or trade. */
const SHARED_WORKERS = [
  ["moses", "moses-okello"],
  ["aisha", "aisha-namukasa"],
  ["david", "david-ssemwogerere"],
  ["peter", "peter-kato"],
  ["sarah", "sarah-nabirye"],
  ["joseph", "joseph-mugisha"],
  ["grace", "grace-atim"],
  ["ivan", "ivan-kigozi"],
] as const;

const PORTRAITS = new Map<string, string>([
  ...SHARED_WORKERS.flatMap(([id, file]) => [[`pw_${id}`, file], [`talent_demo_${id}`, file]] as [string, string][]),
  ["prac_wk_plumber", "ronald-ssekandi"],
  ["prac_wk_electrician", "isaac-wamala"],
  ["prac_wk_cleaner", "prossy-namutebi"],
  ["prac_wk_painter", "hassan-mukasa"],
  ["prac_wk_tailor", "joan-akello"],
  ["prac_wk_driver", "fred-tumwine"],
  ["prac_wk_tutor", "dorothy-nankya"],
  ["prac_wk_gardener", "samuel-kiwanuka"],
  ["prac_wk_caterer", "betty-nalwoga"],
  ["prac_wk_mechanic", "charles-okumu"],
  ["prac_wk_carer", "agnes-tendo"],
  ["prac_wk_developer", "brian-lubwama"],
  ["prac_wk_photographer", "maria-nakitende"],
  ["prac_wk_builder", "paul-oyoo"],
]);

/** Root-relative static assets keep browser-local practice on its own origin, including offline previews. */
export function practiceWorkerPortrait(id: string): string | null {
  const file = PORTRAITS.get(id);
  return file ? `/practice-people/${file}.webp` : null;
}
