import type { CourseDepth } from "@peebee/shared";

export type GlobalLibrarySeed = {
  slug: string;
  topic: string;
  category: string;
  difficulty: "Beginner" | "Intermediate" | "Advanced";
  depth: CourseDepth;
  audience: string;
  learningGoal: string;
  misconceptions: string;
};

/**
 * 20 high-demand, free courses for self-taught learners across 10 categories
 * (mix of short ~15m crash courses, standard ~45m courses, and deep 90m+ studies).
 */
export const GLOBAL_LIBRARY_SEEDS: GlobalLibrarySeed[] = [
  // 1-3: Technology & AI
  {
    slug: "seed-practical-prompt-engineering-ai",
    topic: "Practical Prompt Engineering & Everyday AI Workflows",
    category: "Technology & AI",
    difficulty: "Beginner",
    depth: "short",
    audience: "Curious adult reading for themselves",
    learningGoal: "Write structured prompts, verify AI outputs against hallucinations, and automate daily study or office tasks",
    misconceptions: "That AI thinks like a human, or that longer prompts are always better than clear role-context-constraints",
  },
  {
    slug: "seed-python-programming-foundations",
    topic: "Python Programming Foundations for Self-Taught Builders",
    category: "Technology & AI",
    difficulty: "Beginner",
    depth: "deep",
    audience: "Curious adult reading for themselves",
    learningGoal: "Read and write clean Python functions, loops, data structures, and small real-world automation scripts",
    misconceptions: "That you must be a math genius to code, or that memorizing syntax matters more than breaking problems into steps",
  },
  {
    slug: "seed-cybersecurity-digital-privacy",
    topic: "Cybersecurity & Digital Privacy for Everyday Life",
    category: "Technology & AI",
    difficulty: "Beginner",
    depth: "short",
    audience: "Curious adult reading for themselves",
    learningGoal: "Spot phishing and mobile money scams, set up passkeys/2FA properly, and lock down personal accounts",
    misconceptions: "That antivirus alone protects you, or that ordinary people are too small to be targeted by attackers",
  },

  // 4-6: Business & Entrepreneurship
  {
    slug: "seed-starting-profitable-small-business",
    topic: "Starting & Growing a Profitable Small Business from Scratch",
    category: "Business",
    difficulty: "Beginner",
    depth: "deep",
    audience: "Curious adult reading for themselves",
    learningGoal: "Validate a business idea with real paying customers before spending big capital, price for profit, and retain repeat buyers",
    misconceptions: "That you need a huge loan to start, or that a great product sells itself without distribution",
  },
  {
    slug: "seed-bookkeeping-cashflow-margins",
    topic: "Bookkeeping, Cash Flow & Profit Margins for Small Businesses",
    category: "Business",
    difficulty: "Beginner",
    depth: "standard",
    audience: "Business or professional team",
    learningGoal: "Separate personal and business cash, calculate gross vs net margin, and read a simple monthly profit-and-loss sheet",
    misconceptions: "That high daily sales automatically mean a business is profitable, or that cash in the drawer equals profit",
  },
  {
    slug: "seed-digital-marketing-zero-budget",
    topic: "Digital Marketing, Social Media & Customer Acquisition on a Tight Budget",
    category: "Business",
    difficulty: "Intermediate",
    depth: "standard",
    audience: "Curious adult reading for themselves",
    learningGoal: "Build a repeatable content-to-customer funnel, write clear offers, and measure what actually converts",
    misconceptions: "That viral views equal sales, or that boosting random posts is a real marketing strategy",
  },

  // 7-8: Personal Finance
  {
    slug: "seed-personal-finance-escaping-debt",
    topic: "Personal Finance, Budgeting & Escaping the Debt Trap",
    category: "Finance",
    difficulty: "Beginner",
    depth: "standard",
    audience: "Curious adult reading for themselves",
    learningGoal: "Build a realistic zero-based budget, create an emergency buffer, and pay down high-interest debt systematically",
    misconceptions: "That budgeting means never enjoying life, or that earning more money automatically fixes poor cash habits",
  },
  {
    slug: "seed-investing-compound-interest-wealth",
    topic: "Investing Fundamentals, Compound Interest & Long-Term Wealth",
    category: "Finance",
    difficulty: "Intermediate",
    depth: "deep",
    audience: "Curious adult reading for themselves",
    learningGoal: "Compare treasury bills, index funds, real assets, and inflation risk, and design a diversified long-term plan",
    misconceptions: "That investing is the same as day-trading or get-rich-quick schemes, or that keeping all savings in cash is risk-free",
  },

  // 9-10: Career & Communication
  {
    slug: "seed-public-speaking-persuasive-communication",
    topic: "High-Impact Public Speaking & Persuasive Communication",
    category: "Communication",
    difficulty: "Beginner",
    depth: "short",
    audience: "Curious adult reading for themselves",
    learningGoal: "Structure a memorable 3-minute talk, calm speaking nerves, and hold an audience's attention without reading slides",
    misconceptions: "That great speakers are born extroverts, or that packing more facts onto slides makes a talk more convincing",
  },
  {
    slug: "seed-negotiation-freelancing-pricing",
    topic: "Negotiation, Freelancing & Pricing Your Skills with Confidence",
    category: "Career",
    difficulty: "Intermediate",
    depth: "standard",
    audience: "Curious adult reading for themselves",
    learningGoal: "Anchor value-based prices, handle discount pushback calmly, and close win-win client or salary agreements",
    misconceptions: "That negotiation is an aggressive zero-sum battle, or that lowering your price is the fastest way to win clients",
  },

  // 11-12: Productivity & Psychology
  {
    slug: "seed-deep-work-habit-design",
    topic: "Deep Work, Habit Design & Overcoming Procrastination",
    category: "Productivity",
    difficulty: "Beginner",
    depth: "short",
    audience: "Curious adult reading for themselves",
    learningGoal: "Design distraction-proof focus blocks, replace willpower with cue-routine systems, and finish hard projects consistently",
    misconceptions: "That procrastination is laziness rather than emotional avoidance, or that multitasking gets more done",
  },
  {
    slug: "seed-critical-thinking-cognitive-biases",
    topic: "Critical Thinking, Cognitive Biases & Better Decision-Making",
    category: "Psychology",
    difficulty: "Intermediate",
    depth: "standard",
    audience: "Curious adult reading for themselves",
    learningGoal: "Spot confirmation bias, sunk-cost traps, and misleading statistics in news, business, and everyday arguments",
    misconceptions: "That smart people are immune to cognitive biases, or that gut instinct always beats structured checklists",
  },

  // 13-14: Health & Nutrition
  {
    slug: "seed-everyday-nutrition-metabolism",
    topic: "Everyday Nutrition, Metabolism & Reading Food Labels",
    category: "Health",
    difficulty: "Beginner",
    depth: "short",
    audience: "Curious adult reading for themselves",
    learningGoal: "Balance protein, fiber, and micronutrients on an everyday budget and decode hidden sugars on packaged food labels",
    misconceptions: "That all fats or all carbohydrates are bad, or that expensive detox teas cleanse the body better than the liver",
  },
  {
    slug: "seed-first-aid-household-health",
    topic: "Essential First Aid, Fever Care & Household Health Safety",
    category: "Health",
    difficulty: "Beginner",
    depth: "standard",
    audience: "Curious adult reading for themselves",
    learningGoal: "Respond calmly to burns, choking, bleeding, and dehydration, and recognize red-flag symptoms requiring urgent clinical care",
    misconceptions: "That putting butter or toothpaste on burns helps, or that antibiotics cure viral colds and flu",
  },

  // 15-16: Design & Creativity
  {
    slug: "seed-visual-design-non-designers",
    topic: "Visual Design, Typography & Layout for Non-Designers",
    category: "Design",
    difficulty: "Beginner",
    depth: "short",
    audience: "Curious adult reading for themselves",
    learningGoal: "Use visual hierarchy, contrast, alignment, and whitespace to make posters, decks, and social graphics look studio-grade",
    misconceptions: "That good design means adding more colors and decorations, or that you need expensive software to design cleanly",
  },
  {
    slug: "seed-smartphone-photography-video",
    topic: "Smartphone Photography & Short-Form Video Storytelling",
    category: "Creative",
    difficulty: "Beginner",
    depth: "standard",
    audience: "Curious adult reading for themselves",
    learningGoal: "Compose sharp natural-light photos, record clean voice audio, and edit engaging 60-second stories on any phone",
    misconceptions: "That megapixels matter more than lighting and framing, or that you need a DSLR camera to look professional",
  },

  // 17-18: Science & Engineering
  {
    slug: "seed-solar-power-renewable-energy",
    topic: "Solar Power, Batteries & Off-Grid Renewable Energy Basics",
    category: "Science & Energy",
    difficulty: "Intermediate",
    depth: "standard",
    audience: "Curious adult reading for themselves",
    learningGoal: "Calculate household watt-hour loads, size solar panels and inverters correctly, and avoid common battery-killing mistakes",
    misconceptions: "That solar panels only work in scorching heat, or that any cheap car battery works well for daily solar storage",
  },
  {
    slug: "seed-how-the-internet-cloud-works",
    topic: "How the Internet, Cloud Computing & Modern Networks Actually Work",
    category: "Science & Tech",
    difficulty: "Intermediate",
    depth: "deep",
    audience: "Curious adult reading for themselves",
    learningGoal: "Trace a web request from DNS and fiber cables to TLS encryption, APIs, and edge cloud servers",
    misconceptions: "That the cloud is intangible rather than physical data centers, or that Wi-Fi and the internet are the same thing",
  },

  // 19: History & World Affairs
  {
    slug: "seed-modern-world-history-trade-tech",
    topic: "Modern World History: How Trade, Empires & Technology Shaped Today",
    category: "History",
    difficulty: "Intermediate",
    depth: "deep",
    audience: "Curious adult reading for themselves",
    learningGoal: "Connect the Industrial Revolution, colonial trade networks, and 20th-century geopolitical shifts to today's global economy",
    misconceptions: "That modern borders and global trade patterns were inevitable rather than shaped by specific historical turning points",
  },

  // 20: Agriculture & Sustainability
  {
    slug: "seed-smart-farming-soil-agribusiness",
    topic: "Modern Smart Farming, Soil Health & Agribusiness Essentials",
    category: "Agriculture",
    difficulty: "Beginner",
    depth: "standard",
    audience: "Curious adult reading for themselves",
    learningGoal: "Improve soil organic matter, plan water-smart crop cycles, and reduce post-harvest losses to boost farm income",
    misconceptions: "That heavier chemical fertilizer always increases yield, or that farming success depends on harvest volume rather than market timing",
  },
];
