// GENERATED from the Peebee Learn template pack (out-src/lesson-templates). Do not edit by hand; re-run the generator.
import type { MythBusterData, SafetyProcedureData, LocalGlossaryData, FaqDrawerData, TipsAndMistakesData, MoneyCalculatorData, ReflectionJournalData, StoryPanelsData } from "../families/ExtendedTemplates.js";

export const FIXTURE_41_MYTHS: MythBusterData = {
  "title": "Poultry Myths",
  "subtitle": "Tap to see the fact",
  "myths": [
    {
      "id": "m1",
      "myth": "Local herbs alone cure Newcastle disease.",
      "fact": "There is no cure. Only vaccination prevents it.",
      "whyItMatters": "One outbreak can kill the whole flock."
    },
    {
      "id": "m2",
      "myth": "Eggs from vaccinated hens are unsafe.",
      "fact": "They are safe to eat and sell.",
      "whyItMatters": "Don't skip vaccines out of fear."
    },
    {
      "id": "m3",
      "myth": "More birds in a house means more profit.",
      "fact": "Overcrowding lowers eggs and spreads disease.",
      "whyItMatters": "Give about 4 layers per m²."
    }
  ]
};

export const FIXTURE_42_SAFETY: SafetyProcedureData = {
  "title": "Safe Start for Every Boda Trip",
  "subtitle": "Do this every time",
  "hazard": "Road crash and head injury",
  "protectiveGear": [
    {
      "id": "g1",
      "label": "Helmet",
      "icon": "hard-hat"
    },
    {
      "id": "g2",
      "label": "Reflector vest",
      "icon": "shirt"
    },
    {
      "id": "g3",
      "label": "Closed shoes",
      "icon": "footprints"
    }
  ],
  "steps": [
    {
      "id": "s1",
      "instruction": "Check brakes, lights and horn.",
      "warning": "Never ride with weak brakes."
    },
    {
      "id": "s2",
      "instruction": "Give your passenger a helmet."
    },
    {
      "id": "s3",
      "instruction": "Start slowly and check mirrors."
    },
    {
      "id": "s4",
      "instruction": "Keep left; signal before turning."
    }
  ],
  "stopSigns": [
    "Passenger refuses a helmet",
    "Heavy rain with no visibility",
    "You feel sleepy or have drunk alcohol"
  ],
  "emergency": {
    "label": "Police / emergency",
    "phone": "999"
  },
  "images": {
    "hero": {
      "kind": "image",
      "source": "ai_generated",
      "aspectRatio": "16:9",
      "alt": "Rider and passenger in helmets and reflector vests",
      "prompt": "Realistic illustration of a Ugandan boda rider and passenger both wearing helmets and reflector vests, no text"
    }
  }
};

export const FIXTURE_43_GLOSSARY: LocalGlossaryData = {
  "title": "Market Words",
  "subtitle": "English and Luganda",
  "localLanguage": "Luganda",
  "terms": [
    {
      "id": "t1",
      "term": "Price",
      "localTerm": "Omuwendo",
      "meaning": "How much something costs.",
      "example": "Omuwendo gwa tray ya mayi? — UGX 12,000."
    },
    {
      "id": "t2",
      "term": "Change",
      "localTerm": "Kyenje",
      "meaning": "Money you give back.",
      "example": "Give the right kyenje every time."
    },
    {
      "id": "t3",
      "term": "Profit",
      "localTerm": "Amagoba",
      "meaning": "What you keep after costs.",
      "example": "Amagoba today: UGX 18,000."
    },
    {
      "id": "t4",
      "term": "Debt",
      "localTerm": "Ebbanja",
      "meaning": "Money someone still owes.",
      "example": "Write every ebbanja in the book."
    }
  ]
};

export const FIXTURE_44_FAQ: FaqDrawerData = {
  "title": "Agent Questions",
  "faqs": [
    {
      "id": "f1",
      "question": "What if I run out of cash?",
      "answer": "Ask a nearby agent or your aggregator to swap e-value for cash. Keep their numbers.",
      "tag": "Float"
    },
    {
      "id": "f2",
      "question": "Can a customer withdraw without ID?",
      "answer": "No. Always check a valid ID for withdrawals.",
      "tag": "Rules"
    },
    {
      "id": "f3",
      "question": "How do I earn?",
      "answer": "The network pays you commission on each deposit and withdrawal.",
      "tag": "Money"
    },
    {
      "id": "f4",
      "question": "A wrong number got money. What now?",
      "answer": "Call the network help line at once with the transaction ID.",
      "tag": "Errors"
    }
  ]
};

export const FIXTURE_45_TIPS: TipsAndMistakesData = {
  "title": "Cutting Fabric: Tips & Mistakes",
  "tips": [
    {
      "id": "t1",
      "text": "Wash and iron fabric before cutting."
    },
    {
      "id": "t2",
      "text": "Pin the pattern on the fabric grain."
    },
    {
      "id": "t3",
      "text": "Measure twice, cut once."
    }
  ],
  "mistakes": [
    {
      "id": "m1",
      "text": "Cutting without seam allowance",
      "fix": "Add 1.5 cm on every edge.",
      "costUgx": 15000
    },
    {
      "id": "m2",
      "text": "Using blunt scissors",
      "fix": "Keep fabric-only scissors; sharpen monthly.",
      "costUgx": 5000
    }
  ]
};

export const FIXTURE_46_MONEY: MoneyCalculatorData = {
  "title": "Is My Egg Business Profitable?",
  "subtitle": "One month, 100 layers",
  "currency": "UGX",
  "lines": [
    {
      "id": "l1",
      "label": "Egg trays sold",
      "kind": "income",
      "unitPriceUgx": 12000,
      "quantity": 80,
      "unit": "trays",
      "adjustable": true,
      "min": 0,
      "max": 120,
      "step": 5
    },
    {
      "id": "l2",
      "label": "Layers mash",
      "kind": "cost",
      "unitPriceUgx": 95000,
      "quantity": 7,
      "unit": "bags",
      "adjustable": true,
      "min": 0,
      "max": 12,
      "step": 1
    },
    {
      "id": "l3",
      "label": "Vaccines & drugs",
      "kind": "cost",
      "unitPriceUgx": 40000,
      "quantity": 1,
      "unit": "month",
      "adjustable": false
    },
    {
      "id": "l4",
      "label": "Labour",
      "kind": "cost",
      "unitPriceUgx": 150000,
      "quantity": 1,
      "unit": "month",
      "adjustable": false
    }
  ],
  "resultLabel": "Profit this month",
  "takeaway": "Feed is your biggest cost. Watch it closely.",
  "isIllustrativeFigures": true
};

export const FIXTURE_47_JOURNAL: ReflectionJournalData = {
  "title": "Think About Your Shop",
  "prompts": [
    {
      "id": "p1",
      "prompt": "What is one thing you will change this week?",
      "starter": "This week I will…",
      "allowDictation": true
    },
    {
      "id": "p2",
      "prompt": "Which cost surprised you most?",
      "starter": "I didn't know…",
      "allowDictation": true
    }
  ],
  "privacyNote": "Only you can see this."
};

export const FIXTURE_48_STORY: StoryPanelsData = {
  "title": "Musa's Helmet",
  "characters": [
    {
      "id": "c1",
      "name": "Musa",
      "role": "Boda rider, Entebbe"
    },
    {
      "id": "c2",
      "name": "Auma",
      "role": "Passenger"
    }
  ],
  "panels": [
    {
      "id": "p1",
      "characterId": "c1",
      "caption": "Musa picks up Auma at Kitoro stage.",
      "speech": "Please wear this helmet.",
      "imageAlt": "Rider handing a helmet"
    },
    {
      "id": "p2",
      "characterId": "c2",
      "caption": "Auma says it is a short trip.",
      "speech": "It's only five minutes!",
      "imageAlt": "Passenger waving the helmet away"
    },
    {
      "id": "p3",
      "characterId": "c1",
      "caption": "Musa waits until she puts it on.",
      "speech": "Short trips crash too.",
      "imageAlt": "Passenger fastening helmet"
    },
    {
      "id": "p4",
      "characterId": "c2",
      "caption": "A car stops suddenly. Both are safe.",
      "imageAlt": "Bike braking behind a car"
    }
  ],
  "lesson": "Every trip, every rider, every passenger wears a helmet.",
  "images": {
    "p1": {
      "kind": "image",
      "source": "ai_generated",
      "aspectRatio": "4:3",
      "alt": "Rider handing a helmet to a passenger",
      "prompt": "Warm comic-style illustration: Entebbe boda rider Musa hands a helmet to passenger Auma at Kitoro stage, no text"
    },
    "p2": {
      "kind": "image",
      "source": "ai_generated",
      "aspectRatio": "4:3",
      "alt": "Passenger waving the helmet away",
      "prompt": "Comic-style illustration of the passenger waving the helmet away, no text"
    },
    "p3": {
      "kind": "image",
      "source": "ai_generated",
      "aspectRatio": "4:3",
      "alt": "Passenger fastening the helmet",
      "prompt": "Comic-style illustration of the passenger fastening the helmet, no text"
    },
    "p4": {
      "kind": "image",
      "source": "ai_generated",
      "aspectRatio": "4:3",
      "alt": "Bike braking safely behind a car",
      "prompt": "Comic-style illustration of the boda braking safely behind a stopped car, no text"
    }
  }
};

