/**
 * Real curriculum-grounded fixtures for all 31 Phase 2 templates (completing the full 40-template library).
 */
import type {
  IllustratedExplainerData,
  InteractiveTextbookData,
  KnowledgeCardsData,
  LessonRecapData,
} from "./GeneralTemplates.js";
import type {
  DiscoveryGridData,
  HotspotSceneData,
  PictureDetectiveData,
  VirtualMuseumData,
} from "./DiscoverTemplates.js";
import type {
  ConnectedProcessFlowData,
  InteractiveTimelineData,
  LayeredDiagramData,
  MindMapExplorerData,
  WorkedExampleData,
} from "./UnderstandTemplates.js";
import type {
  BeforeAfterSliderData,
  ComparisonMatrixData,
  RankingLadderData,
  SideBySideComparisonData,
  VennBuilderData,
} from "./CompareTemplates.js";
import type {
  MeasurementLabData,
  PredictAndRevealData,
  VirtualExperimentNotebookData,
  VirtualManipulativesData,
} from "./ExperimentTemplates.js";
import type {
  MatchingBoardData,
  PracticeSheetData,
  SequenceBuilderData,
  SortingBasketsData,
  TraceAndDrawData,
} from "./PracticeTemplates.js";
import type {
  CaseStudyInvestigationData,
  GuidedProjectData,
  PracticalWorkshopData,
  RolePlayDialogueData,
} from "./ApplyTemplates.js";
import type {
  PortfolioAssessmentData,
  PracticalAssessmentData,
} from "./AssessTemplates.js";

export const FIXTURE_02_TEXTBOOK: InteractiveTextbookData = {
  title: "Electricity & Circuits — Chapter 4",
  subtitle: "Foundations of electric charge, potential difference, and closed loops.",
  chapters: [
    {
      id: "ch-1",
      heading: "Electric Charge & Current",
      body: "Electric current is the rate of flow of electric charge past a point in a conducting circuit, measured in Amperes (A). In metallic wires, negatively charged electrons drift opposite to the conventional current direction.",
      keyTerm: { term: "Ampere (A)", definition: "One coulomb of electric charge passing a cross-section of a conductor every second." },
    },
    {
      id: "ch-2",
      heading: "Potential Difference (Voltage)",
      body: "A battery or cell creates a potential difference between its positive and negative terminals. Measured in Volts (V), voltage represents the electrical energy transferred per unit charge moving through a component.",
      keyTerm: { term: "Volt (V)", definition: "One joule of energy transferred per coulomb of charge (1 V = 1 J/C)." },
    },
    {
      id: "ch-3",
      heading: "Series vs Parallel Circuits",
      body: "In a series loop, the same current flows through every component, while total voltage splits across them. In a parallel circuit, each branch receives the full supply voltage and operates independently.",
    },
  ],
};

export const FIXTURE_03_EXPLAINER: IllustratedExplainerData = {
  title: "Water Absorption & Transpiration in a Plant",
  subtitle: "How water travels from soil through root hairs, xylem vessels, and leaf stomata.",
  visualCaption: "Illustrative schematic of plant water transport from roots to leaves.",
  callouts: [
    { id: "c-roots", title: "Root Hair Osmosis", badge: "Intake", explanation: "Root hairs provide a large surface area to absorb soil water by osmosis across selectively permeable membranes." },
    { id: "c-xylem", title: "Xylem Vessel Transport", badge: "Conduit", explanation: "Continuous hollow xylem tubes carry water and dissolved mineral ions upward through cohesion and adhesion." },
    { id: "c-stomata", title: "Stomatal Transpiration", badge: "Pull", explanation: "Water vapor evaporates through tiny leaf stomata, creating transpiration pull that draws the water column upward." },
  ],
};

export const FIXTURE_04_CARDS: KnowledgeCardsData = {
  title: "Physics & Chemistry Core Formulas",
  cards: [
    { id: "kc-1", category: "Electricity", front: "State Ohm's Law formula", back: "V = I × R (Voltage = Current × Resistance)" },
    { id: "kc-2", category: "Mechanics", front: "Formula for Kinetic Energy", back: "KE = ½ m v² (measured in Joules)" },
    { id: "kc-3", category: "Biology", front: "Word equation for Photosynthesis", back: "Carbon dioxide + Water → Glucose + Oxygen (with light & chlorophyll)" },
    { id: "kc-4", category: "Geography", front: "Where does the Victoria Nile exit Lake Victoria?", back: "At Jinja, Eastern Uganda" },
  ],
};

export const FIXTURE_05_RECAP: LessonRecapData = {
  title: "Unit 1 Revision & Reflection",
  takeaways: [
    { id: "r-1", text: "Current is directly proportional to voltage for an ohmic conductor at constant temperature.", recallPrompt: "What happens to I if R doubles while V stays fixed?" },
    { id: "r-2", text: "The Napoleonic Code unified civil law across France and influenced modern legal codes.", recallPrompt: "Name two areas governed by the 1804 Civil Code." },
    { id: "r-3", text: "Uganda's Western Rift formed the non-volcanic Rwenzori block mountains.", recallPrompt: "Contrast the formation of Mt. Elgon and the Rwenzoris." },
  ],
};

export const FIXTURE_07_HOTSPOT: HotspotSceneData = {
  title: "Parts of an Insect-Pollinated Flower",
  sceneLabel: "Illustrative flower cross-section",
  hotspots: [
    { id: "hs-1", label: "Petals (Corolla)", x: 50, y: 26, detail: "Brightly colored petals attract insect pollinators such as bees and butterflies." },
    { id: "hs-2", label: "Ovary & Ovules", x: 50, y: 50, detail: "Contains ovules which develop into seeds after fertilization." },
    { id: "hs-3", label: "Anther (Stamen)", x: 66, y: 40, detail: "Produces pollen grains carrying male gametes." },
    { id: "hs-4", label: "Sepals (Calyx)", x: 35, y: 66, detail: "Protect the developing flower bud before it opens." },
  ],
};

export const FIXTURE_08_MUSEUM: VirtualMuseumData = {
  title: "East African Heritage & Material Culture",
  exhibits: [
    { id: "ex-1", name: "Barkcloth (Olubugo)", era: "Traditional – Present", origin: "Buganda, Central Uganda", material: "Inner bark of Mutuba (Ficus natalensis)", description: "UNESCO-recognized craft produced by steaming and beating Mutuba bark into supple terracotta-toned cloth." },
    { id: "ex-2", name: "Iron Smelting Tuyère", era: "Iron Age (~500 BCE – 1500 CE)", origin: "Great Lakes Region", material: "Fired clay & iron slag", description: "Clay air-blast pipe used with bellows to raise furnace temperatures for smelting iron ore into hoes and spears." },
    { id: "ex-3", name: "Kigezi Woven Granary Basket", era: "19th–20th Century", origin: "Southwestern Uganda", material: "Papyrus & sorghum stalks", description: "Ventilated storage vessel engineered to protect harvested millet and beans from moisture and pests." },
  ],
};

export const FIXTURE_09_DETECTIVE: PictureDetectiveData = {
  title: "Wetland Ecosystem Health Inquiry",
  question: "Which visual clues indicate a healthy, functioning freshwater wetland?",
  clues: [
    { id: "cl-1", label: "Dense papyrus reeds filtering incoming runoff", isKeyEvidence: true, note: "Papyrus root mats trap silt and absorb excess nutrients naturally." },
    { id: "cl-2", label: "Presence of crested cranes and diverse amphibians", isKeyEvidence: true, note: "Amphibians and wetland birds are strong bio-indicators of clean water." },
    { id: "cl-3", label: "Thick green algal mat covering stagnant dark water", isKeyEvidence: false, note: "Algal blooms signal nutrient pollution (eutrophication), not healthy balance." },
  ],
  conclusion: "Healthy wetlands combine native filtration vegetation (papyrus) with high indicator-species biodiversity.",
};

export const FIXTURE_10_GRID: DiscoveryGridData = {
  title: "Essential Workshop Tools & Uses",
  categories: ["Measuring", "Cutting", "Fastening"],
  tiles: [
    { id: "dg-1", title: "Vernier Caliper", category: "Measuring", teaser: "0.02 mm precision", detail: "Measures internal diameters, external widths, and depths with high mechanical accuracy." },
    { id: "dg-2", title: "Spirit Level", category: "Measuring", teaser: "Horizontal & plumb check", detail: "Uses a liquid-filled vial and air bubble to verify true level surfaces in masonry and carpentry." },
    { id: "dg-3", title: "Tenon Saw", category: "Cutting", teaser: "Fine joinery cuts", detail: "Stiff brass or steel spine keeps the blade rigid for accurate straight cuts in timber joints." },
    { id: "dg-4", title: "Torque Wrench", category: "Fastening", teaser: "Controlled bolt tension", detail: "Clicks at a preset turning force to prevent over-tightening engine or structural bolts." },
  ],
};

export const FIXTURE_11_TIMELINE: InteractiveTimelineData = {
  title: "Napoleon Bonaparte's Career (1793–1815)",
  periods: ["Revolution", "Empire", "Fall"],
  events: [
    { id: "tl-1", date: "1793", period: "Revolution", title: "Siege of Toulon", summary: "Young Captain Bonaparte positioned artillery on commanding heights to force the British fleet out.", impact: "Launched his rapid rise to brigadier general at age 24." },
    { id: "tl-2", date: "1804", period: "Empire", title: "Napoleonic Code & Coronation", summary: "Codified uniform French civil law and crowned himself Emperor of the French.", impact: "Reshaped civil law across Europe and beyond." },
    { id: "tl-3", date: "1812", period: "Fall", title: "Invasion of Russia", summary: "Over 600,000 troops marched toward Moscow; logistics failure and winter devastated the army.", impact: "Broke French military dominance across the continent." },
    { id: "tl-4", date: "1815", period: "Fall", title: "Battle of Waterloo", summary: "Coalition forces under Wellington and Blücher defeated Napoleon in Belgium.", impact: "Ended the Hundred Days and led to final exile on Saint Helena." },
  ],
};

export const FIXTURE_12_PROCESS: ConnectedProcessFlowData = {
  title: "The Hydrological (Water) Cycle",
  isCyclic: true,
  steps: [
    { id: "pf-1", title: "Evaporation", detail: "Solar energy heats surface water in lakes like Lake Victoria, turning liquid water into invisible water vapor." },
    { id: "pf-2", title: "Condensation", detail: "Warm moist air rises, cools at higher altitude, and condenses around dust particles to form clouds." },
    { id: "pf-3", title: "Precipitation", detail: "Water droplets coalesce until heavy enough to fall as rain or hail over highlands and plateaus." },
    { id: "pf-4", title: "Collection & Runoff", detail: "Rainwater infiltrates soil aquifers or flows through rivers back into lakes and oceans." },
  ],
};

export const FIXTURE_13_MINDMAP: MindMapExplorerData = {
  title: "Causes of the French Revolution (1789)",
  rootLabel: "1789 French Revolution",
  branches: [
    {
      id: "mm-1",
      title: "Financial Crisis",
      relation: "Economic Root",
      children: [
        { id: "mm-1a", label: "War Debt", detail: "Costly involvement in the Seven Years' War and American Revolution emptied the royal treasury." },
        { id: "mm-1b", label: "Unfair Taxation", detail: "The First and Second Estates held vast land yet paid almost no direct land tax (taille)." },
      ],
    },
    {
      id: "mm-2",
      title: "Social Inequality",
      relation: "Structural Root",
      children: [
        { id: "mm-2a", label: "Three Estates System", detail: "The Third Estate made up ~98% of France's population but could be outvoted 2-to-1 by Clergy and Nobility." },
        { id: "mm-2b", label: "1788 Harvest Failure", detail: "Severe hailstorms and winter drove bread prices to over half an urban worker's daily wage." },
      ],
    },
  ],
};

export const FIXTURE_14_LAYERED: LayeredDiagramData = {
  title: "Layers of Earth's Atmosphere",
  layers: [
    { id: "ly-1", label: "Thermosphere (85–600 km)", color: "#6366F1", functionNote: "Absorbs high-energy solar radiation; home to auroras and the International Space Station." },
    { id: "ly-2", label: "Mesosphere (50–85 km)", color: "#0EA5E9", functionNote: "Coldest atmospheric layer where most meteoroids burn up on entry." },
    { id: "ly-3", label: "Stratosphere (12–50 km)", color: "#C9A227", functionNote: "Contains the protective ozone layer absorbing harmful ultraviolet rays." },
    { id: "ly-4", label: "Troposphere (0–12 km)", color: "#1B7A4E", functionNote: "Densest layer containing almost all weather, clouds, and breathable air." },
  ],
};

export const FIXTURE_15_WORKED: WorkedExampleData = {
  title: "Calculating Equivalent Series Resistance & Current",
  problemStatement: "Two resistors of 4 Ω and 8 Ω are connected in series across a 24 V battery. Find the circuit current.",
  formula: "R_total = R₁ + R₂   ·   I = V / R_total",
  steps: [
    { id: "we-1", label: "Find total series resistance", working: "R_total = 4 Ω + 8 Ω = 12 Ω", hint: "In series, resistances add directly." },
    { id: "we-2", label: "Substitute V and R_total into Ohm's Law", working: "I = 24 V / 12 Ω", hint: "Divide supply voltage by total resistance." },
    { id: "we-3", label: "Compute current with SI unit", working: "I = 2.0 A" },
  ],
  finalAnswer: "2.0 A",
};

export const FIXTURE_16_COMPARE: SideBySideComparisonData = {
  title: "Plant Cells vs Animal Cells",
  subjectA: "Plant Cell",
  subjectB: "Animal Cell",
  rows: [
    { id: "cmp-1", criterion: "Cell Wall", valueA: "Rigid cellulose cell wall providing fixed shape", valueB: "Absent — flexible cell membrane only" },
    { id: "cmp-2", criterion: "Chloroplasts", valueA: "Present in green tissues for photosynthesis", valueB: "Absent — obtains energy from food" },
    { id: "cmp-3", criterion: "Vacuole", valueA: "Single large central permanent vacuole", valueB: "Small, temporary vacuoles if present" },
  ],
};

export const FIXTURE_17_SLIDER: BeforeAfterSliderData = {
  title: "Terraced Farming & Soil Conservation (Kigezi Hills)",
  beforeLabel: "Before Terracing",
  beforeSummary: "Steep unprotected slopes lose fertile topsoil rapidly during heavy tropical rains.",
  afterLabel: "After Terracing",
  afterSummary: "Contour bunds and grass strips slow runoff, retain moisture, and stabilize crop yields.",
};

export const FIXTURE_18_MATRIX: ComparisonMatrixData = {
  title: "Renewable Energy Options for Rural Clinics",
  columns: ["Solar PV + Battery", "Mini-Hydro", "Biogas"],
  rows: [
    { id: "mx-1", criterion: "Best Geography", cells: ["Sunny plateaus nationwide", "Perennial highland rivers", "Livestock farming communities"] },
    { id: "mx-2", criterion: "Setup Speed", cells: ["Fast (days)", "Moderate–Slow (months)", "Fast (weeks)"] },
    { id: "mx-3", criterion: "Key Maintenance", cells: ["Panel cleaning & battery care", "Intake screen & turbine grease", "Daily feedstock & digester check"] },
  ],
};

export const FIXTURE_19_VENN: VennBuilderData = {
  title: "Classify Vertebrate Traits: Amphibians vs Reptiles",
  leftLabel: "Amphibians",
  rightLabel: "Reptiles",
  traits: [
    { id: "vn-1", label: "Moist permeable skin without scales", correctZone: "left" },
    { id: "vn-2", label: "Dry scaly skin adapted to land", correctZone: "right" },
    { id: "vn-3", label: "Cold-blooded (ectothermic) vertebrate", correctZone: "both" },
    { id: "vn-4", label: "Metamorphosis from aquatic tadpole", correctZone: "left" },
  ],
};

export const FIXTURE_20_LADDER: RankingLadderData = {
  title: "Prioritize Cold-Chain Emergency Actions",
  criterionLabel: "Most Urgent First",
  items: [
    { id: "rk-1", label: "Check live pouch temperature sensor", note: "Confirm whether medicine is still inside 2–8 °C." },
    { id: "rk-2", label: "Inform clinic pharmacist with honest ETA", note: "Prevents clinical disruption and builds trust." },
    { id: "rk-3", label: "Prepare backup ice-pack relay if nearing 7.5 °C", note: "Protects cold-chain integrity proactively." },
    { id: "rk-4", label: "Log incident in post-delivery audit report", note: "Supports continuous route improvement." },
  ],
};

export const FIXTURE_21_PREDICT: PredictAndRevealData = {
  title: "Float or Sink: Fresh Egg in Pure Water vs Salt Water",
  setup: "A raw chicken egg sinks to the bottom of a glass of pure tap water. We dissolve 4 tablespoons of table salt into the water and gently place the egg back in.",
  choices: [
    { id: "pr-1", label: "The egg floats near the surface", isObservedOutcome: true },
    { id: "pr-2", label: "The egg sinks faster to the bottom", isObservedOutcome: false },
    { id: "pr-3", label: "The egg dissolves immediately", isObservedOutcome: false },
  ],
  reviewedOutcome: "The egg floats in dense salt water.",
  explanation: "Dissolving salt increases water density until the salt solution is denser than the egg, creating enough upward buoyant force to make it float.",
};

export const FIXTURE_23_MANIPULATIVES: VirtualManipulativesData = {
  title: "Build Equivalent Fractions",
  goalPrompt: "Combine fraction pieces to equal exactly 1 whole (1.0).",
  targetValue: 1,
  unitLabel: "whole",
  pieceValues: [
    { id: "fr-half", label: "1/2", value: 0.5 },
    { id: "fr-quarter", label: "1/4", value: 0.25 },
    { id: "fr-eighth", label: "1/8", value: 0.125 },
  ],
};

export const FIXTURE_24_MEASUREMENT: MeasurementLabData = {
  title: "Read the Calibrated Centimetre Scale",
  specimenLabel: "Copper wire sample",
  unit: "cm",
  maxScale: 10,
  actualReading: 6.5,
  tolerance: 0.2,
};

export const FIXTURE_25_NOTEBOOK: VirtualExperimentNotebookData = {
  title: "Bean Seed Germination Observation Log",
  procedureSteps: [
    "Place 5 healthy bean seeds on damp cotton wool in Dish A (warmth + moisture).",
    "Place 5 identical seeds on dry cotton wool in Dish B (control).",
    "Observe radicle emergence over 5 days without letting Dish A dry out.",
  ],
  preparedData: [
    { day: "Day 1", observation: "Dish A seeds swell as they absorb water; Dish B unchanged.", source: "prepared" },
    { day: "Day 3", observation: "Dish A seed coats split and white radicles (roots) emerge.", source: "prepared" },
    { day: "Day 5", observation: "Dish A develops shoots (plumules); Dish B shows zero germination.", source: "prepared" },
  ],
};

export const FIXTURE_26_MATCHING: MatchingBoardData = {
  title: "Match Laboratory Instruments to Measurements",
  pairs: [
    { id: "mb-1", left: "Ammeter", right: "Electric Current (A)" },
    { id: "mb-2", left: "Voltmeter", right: "Potential Difference (V)" },
    { id: "mb-3", left: "Thermometer", right: "Temperature (°C)" },
  ],
};

export const FIXTURE_27_SORTING: SortingBasketsData = {
  title: "Sort Materials: Conductors vs Insulators",
  baskets: [
    { id: "b-cond", label: "Conductor" },
    { id: "b-ins", label: "Insulator" },
  ],
  items: [
    { id: "sb-1", label: "Copper wire", correctBasketId: "b-cond" },
    { id: "sb-2", label: "Dry rubber glove", correctBasketId: "b-ins" },
    { id: "sb-3", label: "Aluminium foil", correctBasketId: "b-cond" },
    { id: "sb-4", label: "Plastic ruler", correctBasketId: "b-ins" },
  ],
};

export const FIXTURE_28_TRACE: TraceAndDrawData = {
  title: "Trace the Letter 'P' & Technical Curve",
  guideLabel: "Uppercase P — vertical stem then clockwise upper loop",
  guidePathText: "P",
};

export const FIXTURE_29_SEQUENCE: SequenceBuilderData = {
  title: "Order the Scientific Method Steps",
  correctOrder: [
    "Ask a testable question",
    "Form a hypothesis",
    "Run a controlled test & record data",
    "Analyze evidence and conclude",
  ],
};

export const FIXTURE_30_SHEET: PracticeSheetData = {
  title: "Mental Arithmetic & Unit Conversion Drill",
  problems: [
    { id: "ps-1", prompt: "Convert 2.5 km into metres (number only):", expected: "2500", hint: "Multiply by 1000." },
    { id: "ps-2", prompt: "Solve for x: 3x + 6 = 21", expected: "5", hint: "Subtract 6, then divide by 3." },
    { id: "ps-3", prompt: "What is 15% of 200?", expected: "30", hint: "10% is 20, plus half of 20." },
  ],
};

export const FIXTURE_32_CASE: CaseStudyInvestigationData = {
  title: "Investigating 19th-Century Trade Routes in East Africa",
  brief: "Inspect three historical source excerpts, pin the strongest evidence, and draft your synthesis.",
  documents: [
    { id: "cs-1", title: "Baganda Royal Court Ledger", source: "Oral & Archival Synthesis", excerpt: "Long-distance caravans exchanged barkcloth, iron hoes, and ivory for coastal cotton textiles and copper wire." },
    { id: "cs-2", title: "Lake Victoria Canoe Guilds", source: "Regional Maritime History", excerpt: "Sesse island canoe builders maintained rapid water transport linking northern and southern lake ports." },
    { id: "cs-3", title: "Coastal Caravan Diary (1860s)", source: "Historical Chronicle", excerpt: "Market hubs thrived where local agricultural surplus could reliably supply travelling traders." },
  ],
};

export const FIXTURE_33_ROLEPLAY: RolePlayDialogueData = {
  title: "Ordering Breakfast at a Café in French",
  setting: "You are practicing polite everyday café phrases in French.",
  partnerName: "Serveur (Café Attendant)",
  turns: [
    {
      id: "rp-1",
      partnerLine: "Bonjour ! Qu'est-ce que vous prenez ce matin ?",
      options: [
        { id: "rp-1a", text: "Bonjour ! Je voudrais un café et un croissant, s'il vous plaît.", feedback: "Polite and natural — using 'Je voudrais' + 's'il vous plaît' is ideal." },
        { id: "rp-1b", text: "Donne-moi café maintenant.", feedback: "Too abrupt! Prefer 'Je voudrais...' for polite requests." },
      ],
    },
    {
      id: "rp-2",
      partnerLine: "Très bien. Sur place ou à emporter ?",
      options: [
        { id: "rp-2a", text: "Sur place, merci beaucoup.", feedback: "Spot on — 'Sur place' means dining in, 'à emporter' means takeaway." },
        { id: "rp-2b", text: "À emporter, s'il vous plaît.", feedback: "Great — clear and polite for takeaway." },
      ],
    },
  ],
};

export const FIXTURE_34_WORKSHOP: PracticalWorkshopData = {
  title: "Hands-On Workshop: Baking Banana Bread Safely",
  materials: ["3 ripe matooke/sweet bananas", "250 g wheat flour", "100 g sugar", "2 eggs", "Baking tin & oven mitts"],
  safetyNote: "Use oven mitts when handling hot tins; younger learners require adult supervision.",
  steps: [
    { id: "pw-1", text: "Wash hands, sanitize counter, and preheat oven to 180 °C." },
    { id: "pw-2", text: "Mash ripe bananas smoothly and whisk in eggs and sugar." },
    { id: "pw-3", text: "Fold in sifted flour gently until no dry pockets remain." },
    { id: "pw-4", text: "Bake 45 minutes until a clean skewer comes out dry, then cool 15 minutes." },
  ],
};

export const FIXTURE_35_PROJECT: GuidedProjectData = {
  title: "School Kitchen Garden & Micro-Budget Project",
  goal: "Plan, plant, and track costs for a sustainable spinach and tomato plot.",
  milestones: [
    { id: "gp-1", title: "Site & Soil Plan", deliverable: "Sketch bed dimensions and compost plan.", rubricCue: "Clear drainage and sun exposure noted." },
    { id: "gp-2", title: "Seed & Tool Budget", deliverable: "Itemize seed, mulch, and watering-can costs in UGX.", rubricCue: "Realistic local pricing with totals checked." },
    { id: "gp-3", title: "4-Week Harvest Log", deliverable: "Record weekly growth and yield weight.", rubricCue: "Consistent dates and honest observations." },
  ],
};

export const FIXTURE_39_PRACTICAL: PracticalAssessmentData = {
  title: "Practical Assessment: Hygienic Food Preparation",
  taskPrompt: "Demonstrate safe knife handling, cross-contamination prevention, and temperature control.",
  rubric: [
    { id: "pa-1", criterion: "Sanitation & Hand Hygiene", maxPoints: 10, standard: "Hands washed, surfaces sanitized, separate boards for raw and ready-to-eat items." },
    { id: "pa-2", criterion: "Technique & Timing", maxPoints: 15, standard: "Safe grip, uniform cuts, and food cooked to verified safe internal temperature." },
    { id: "pa-3", criterion: "Clean-down & Waste Sorting", maxPoints: 5, standard: "Workstation cleared and organic/recyclable waste separated properly." },
  ],
};

export const FIXTURE_40_PORTFOLIO: PortfolioAssessmentData = {
  title: "Term 2 Integrated STEM & Writing Portfolio",
  termLabel: "Term 2 · 2026",
  artifacts: [
    { id: "pf-a1", title: "Ohm's Law Lab Report (v2)", version: "v2.0", date: "14 Nov 2026", status: "reviewed", summary: "Includes I-V graph, error analysis, and educator feedback on unit notation." },
    { id: "pf-a2", title: "Uganda Watershed Map Essay", version: "v1.2", date: "02 Dec 2026", status: "submitted", summary: "Compares Lake Victoria basin hydrology with Rwenzori glacial streams." },
    { id: "pf-a3", title: "Kitchen Garden Budget Sheet", version: "v1.0", date: "18 Dec 2026", status: "draft", summary: "Draft cost breakdown awaiting final harvest yield update." },
  ],
};
