/** The kinds of work people can be hired for on Peebee Hire, grouped for search suggestions and the filter sheet.
 * Written for Uganda and East Africa. This is a browsing aid: it never limits what a worker can list. */

export type HireCategory = {
  id: string;
  label: string;
  /** Lucide icon name (kebab-case), mapped to a component by each app. */
  icon: string;
  roles: string[];
};

export const HIRE_CATEGORIES: HireCategory[] = [
  { id: "home-and-domestic", label: "Home & domestic", icon: "house", roles: ["Housekeeper / maid", "Home cook", "Gardener / groundskeeper", "Compound and yard cleaner", "Laundry and ironing (dhobi)", "House manager / steward", "Pet sitter / dog walker", "Home organiser"] },
  { id: "childcare-and-elder-care", label: "Childcare & elder care", icon: "baby", roles: ["Nanny / babysitter", "Day-care helper", "Newborn / maternity aide", "Elderly caretaker / companion", "Special-needs carer", "After-school childminder"] },
  { id: "construction-and-site", label: "Construction & site", icon: "hard-hat", roles: ["Mason / bricklayer", "Site porter / labourer", "Concrete worker (fundi wa simenti)", "Steel fixer", "Scaffolding rigger", "Site foreman / supervisor", "Gypsum / ceiling installer", "Fence and gate installer", "Demolition labourer", "Landscaper (hardscape)"] },
  { id: "building-trades", label: "Building trades", icon: "hammer", roles: ["Carpenter", "Cabinet maker / joiner", "Painter", "Tiler", "Plumber", "Electrician", "Welder", "Roofer", "Plasterer / renderer", "Glazier", "Stone mason", "Aluminium / window fabricator", "Sign writer"] },
  { id: "driving-and-transport", label: "Driving & transport", icon: "car-front", roles: ["Personal / family driver", "Boda rider", "Special-hire / taxi driver", "Truck / lorry driver", "Trailer / long-haul driver", "School-bus or staff-van driver", "Ambulance driver", "Movers and packers", "Delivery rider", "Forklift operator", "Boat / canoe operator"] },
  { id: "events-and-entertainment", label: "Events & entertainment", icon: "party-popper", roles: ["Usher", "MC / host", "DJ", "Decorator / florist", "Photographer", "Videographer", "Sound / PA technician", "Lighting technician", "Event coordinator", "Tent, chairs and staging crew", "Cultural dancer / performer"] },
  { id: "hospitality-and-catering", label: "Hospitality & catering", icon: "chef-hat", roles: ["Caterer", "Event or private chef", "Waiter / waitress", "Bartender", "Baker", "Butcher", "Kitchen porter", "Juice or street-food helper"] },
  { id: "education-and-tutoring", label: "Education & tutoring", icon: "graduation-cap", roles: ["Academic tutor (primary or secondary)", "Exam coach (PLE, UCE, UACE / UNEB)", "Nursery / ECD assistant", "Music teacher", "Language teacher (English, Luganda, Kiswahili, French)", "Computer / ICT tutor", "Driving instructor", "School sports coach", "Special-needs support teacher"] },
  { id: "tourism-and-travel", label: "Tourism & travel", icon: "compass", roles: ["Tour guide", "Safari / game guide", "Interpreter / translator", "Mountain / hiking porter", "Travel fixer / coordinator", "Boat-safari captain", "Cultural guide"] },
  { id: "farm-and-agriculture", label: "Farm & agriculture", icon: "tractor", roles: ["Farm hand / shamba worker", "Herder / herdsman", "Harvest worker", "Tractor operator", "Poultry attendant", "Dairy worker", "Fish-farm worker", "Beekeeper", "Irrigation technician", "Veterinary assistant", "Coffee, tea or cocoa picker", "Greenhouse worker"] },
  { id: "office-and-admin", label: "Office & admin", icon: "briefcase", roles: ["Receptionist", "Data-entry clerk", "Accountant / bookkeeper", "Secretary / typist", "Office messenger", "Storekeeper / inventory clerk", "Personal assistant", "Customer-service agent", "Accounts cashier", "Legal clerk"] },
  { id: "beauty-and-wellness", label: "Beauty & wellness", icon: "scissors", roles: ["Hairdresser / salonist", "Barber", "Makeup artist", "Nail technician", "Massage therapist", "Spa attendant", "Bridal stylist"] },
  { id: "tech-and-creative", label: "Tech & creative", icon: "laptop", roles: ["Phone and computer repair technician", "Graphic designer", "Web or app developer (contract)", "Video editor", "Social-media manager", "Studio photographer", "Printer / signage maker", "CAD draughtsman", "Network / CCTV technician"] },
  { id: "health-care", label: "Health care", icon: "heart-pulse", roles: ["Private / home nurse", "Nursing aide", "Midwife", "Physiotherapist", "Community health worker", "Pharmacy assistant", "First aider", "Nutritionist"] },
  { id: "shop-and-sales", label: "Shop & sales", icon: "store", roles: ["Shop attendant", "Salesperson", "Merchandiser", "Market stall assistant", "Cashier / till operator", "Stock taker", "Brand promoter"] },
  { id: "auto-and-mechanics", label: "Auto & mechanics", icon: "wrench", roles: ["Motor mechanic", "Panel beater", "Auto electrician", "Tyre fitter", "Boda mechanic", "Generator mechanic", "Fleet or contract car washer"] },
  { id: "security-and-protection", label: "Security & protection", icon: "shield", roles: ["Home askari / watchman", "Commercial security guard", "Event security / bouncer", "CCTV operator", "Cash-in-transit guard", "Dog handler"] },
  { id: "cleaning-and-facilities", label: "Cleaning & facilities", icon: "spray-can", roles: ["Office cleaner", "Janitor", "Fumigator / pest control", "Waste collector", "Window cleaner", "Commercial laundry worker", "Car-park or compound attendant"] },
  { id: "tailoring-and-textiles", label: "Tailoring & textiles", icon: "shirt", roles: ["Tailor / dressmaker", "Fashion designer (contract)", "Shoe repair / cobbler", "Upholsterer", "Knitter / weaver", "Embroidery / kitenge artist"] },
  { id: "energy-water-and-utilities", label: "Energy, water & utilities", icon: "zap", roles: ["Solar installer", "Generator operator", "Water-pump technician", "Gas installer", "Electric-fence technician"] },
  { id: "sports-and-fitness", label: "Sports & fitness", icon: "dumbbell", roles: ["Personal trainer", "Football or netball coach", "Gym instructor", "Swimming coach", "Match official / referee (event)"] },
];

export type HireRoleMatch = { role: string; categoryId: string; categoryLabel: string; icon: string };

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();

/** Roles whose name (or a "/"-separated alternative, or the category name) matches the typed text. Starts-with matches come first. */
export function searchHireRoles(query: string, limit = 6): HireRoleMatch[] {
  const q = norm(query);
  if (q.length < 2) return [];
  const hits: (HireRoleMatch & { rank: number })[] = [];
  for (const c of HIRE_CATEGORIES) {
    for (const role of c.roles) {
      const names = [role, ...role.split("/")].map(norm);
      const words = names.flatMap((n) => n.split(" "));
      let rank = -1;
      if (names.some((n) => n === q)) rank = 0;
      else if (names.some((n) => n.startsWith(q))) rank = 1;
      else if (words.some((w) => w.startsWith(q))) rank = 2;
      else if (names.some((n) => n.includes(q))) rank = 3;
      else if (norm(c.label).includes(q)) rank = 4;
      if (rank >= 0) hits.push({ role, categoryId: c.id, categoryLabel: c.label, icon: c.icon, rank });
    }
  }
  return hits.sort((a, b) => a.rank - b.rank).slice(0, limit).map(({ rank: _rank, ...rest }) => rest);
}

const FILLER = new Set(["and", "the", "for", "private", "home", "worker", "workers", "assistant", "staff", "crew", "helper", "attendant", "clerk", "contract", "general"]);

/** Words that tell a worker profile offers a role: each "/"-separated name, whole when it is one word, else its meaningful words. */
export function hireRoleKeywords(role: string): string[] {
  const out = new Set<string>();
  for (const alt of role.replace(/\(.*?\)/g, (m) => ` ${m.slice(1, -1)} `).split("/")) {
    const words = norm(alt).split(" ").filter(Boolean);
    if (words.length === 1) out.add(words[0]);
    else for (const w of words) if (w.length >= 4 && !FILLER.has(w)) out.add(w);
  }
  return [...out];
}

/** Keywords for a whole category: those of every role in it. */
export function hireCategoryKeywords(categoryId: string): string[] {
  const c = HIRE_CATEGORIES.find((x) => x.id === categoryId);
  return c ? [...new Set(c.roles.flatMap(hireRoleKeywords))] : [];
}

/** Stable database ids for the Hire catalogue (talent_categories): a category is `thc_<id>`, a role is `thr_<category>__<slug>`. */
export const hireCategoryDbId = (categoryId: string) => `thc_${categoryId}`;
export const hireRoleSlug = (role: string) => norm(role).replace(/ /g, "-").slice(0, 60);
export const hireRoleDbId = (categoryId: string, role: string) => `thr_${categoryId}__${hireRoleSlug(role)}`;

/** Every role with its database id, in catalogue order. */
export function hireRoleIndex(): { id: string; role: string; categoryId: string; categoryDbId: string }[] {
  return HIRE_CATEGORIES.flatMap((c) => c.roles.map((role) => ({ id: hireRoleDbId(c.id, role), role, categoryId: c.id, categoryDbId: hireCategoryDbId(c.id) })));
}
