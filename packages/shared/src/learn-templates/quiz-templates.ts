/**
 * Peebee Learn quiz template pack (2026-12-31). Every template compiles to a DynamicQuizQuestion
 * of an existing DynamicQuestionType, so DynamicQuizPlayer can run it today.
 * Suggested home: packages/shared/src/learn-templates/quiz-templates.ts
 */
import type { DynamicQuestionType, DynamicQuizQuestion } from "./types.js";

export interface QuizTemplateDefinition {
  quizTemplateId: string;
  number: string;
  label: string;
  questionType: DynamicQuestionType;
  useWhen: string;
  generationRules: string[];
  requiredFields: (keyof DynamicQuizQuestion)[];
  scoring: string;
  autoGraded: boolean;
  feedback: { correct: string; wrong: string };
  accessibility: string;
  example: DynamicQuizQuestion;
}

export const QUIZ_TEMPLATES: QuizTemplateDefinition[] = [
  {
    "quizTemplateId": "single_choice",
    "number": "01",
    "label": "Single Choice",
    "questionType": "single",
    "useWhen": "One clearly correct answer among 3-4 options.",
    "generationRules": [
      "3-4 options, max 8 words",
      "one correct; distractors are real mistakes"
    ],
    "requiredFields": [
      "options",
      "correctIndex"
    ],
    "scoring": "All-or-nothing: points if correctIndex chosen.",
    "autoGraded": true,
    "feedback": {
      "correct": "Right. {{explanation}}",
      "wrong": "Not quite. The answer is {{correctSummary}}. {{explanation}}"
    },
    "accessibility": "Large option cards, full-row tap target, read-aloud of prompt and options.",
    "example": {
      "id": "q1",
      "type": "single",
      "prompt": "Who must wear a helmet on a boda?",
      "points": 1,
      "options": [
        "Only the rider",
        "Rider and passenger",
        "Only at night"
      ],
      "correctIndex": 1,
      "hint": "Think about everyone on the bike.",
      "explanation": "The law requires both rider and passenger to wear helmets.",
      "images": {
        "stimulus": {
          "kind": "image",
          "source": "ai_generated",
          "aspectRatio": "1:1",
          "alt": "Boda rider and passenger in helmets",
          "prompt": "Illustration of a Ugandan boda rider and passenger both wearing helmets, no text"
        }
      }
    }
  },
  {
    "quizTemplateId": "multiple_select",
    "number": "02",
    "label": "Multiple Select",
    "questionType": "multiple",
    "useWhen": "Several answers are correct and learners must find all.",
    "generationRules": [
      "4-6 options",
      "2-3 correct",
      "say 'Choose all that apply' in prompt"
    ],
    "requiredFields": [
      "options",
      "correctIndexes"
    ],
    "scoring": "Points only when the selected set equals correctIndexes.",
    "autoGraded": true,
    "feedback": {
      "correct": "Right. {{explanation}}",
      "wrong": "Not quite. The answer is {{correctSummary}}. {{explanation}}"
    },
    "accessibility": "Each option is a toggle card announced as selected/not selected; no checkmarks, gold border only.",
    "example": {
      "id": "q1",
      "type": "multiple",
      "prompt": "Which IDs can a customer use to withdraw? Choose all that apply.",
      "points": 2,
      "options": [
        "National ID",
        "Passport",
        "School report",
        "Driving permit"
      ],
      "correctIndexes": [
        0,
        1,
        3
      ],
      "explanation": "Government photo IDs are accepted. A school report is not an ID."
    }
  },
  {
    "quizTemplateId": "true_false",
    "number": "03",
    "label": "True or False",
    "questionType": "true_false",
    "useWhen": "Checking one clear statement.",
    "generationRules": [
      "statement max 15 words",
      "avoid double negatives"
    ],
    "requiredFields": [
      "answerBool"
    ],
    "scoring": "Points if answerBool matches.",
    "autoGraded": true,
    "feedback": {
      "correct": "Right. {{explanation}}",
      "wrong": "Not quite. The answer is {{correctSummary}}. {{explanation}}"
    },
    "accessibility": "Two equal large buttons, True on the right.",
    "example": {
      "id": "q1",
      "type": "true_false",
      "prompt": "Newcastle disease can be prevented by vaccination.",
      "points": 1,
      "answerBool": true,
      "explanation": "Vaccinate on schedule; there is no cure once birds are sick."
    }
  },
  {
    "quizTemplateId": "image_choice",
    "number": "04",
    "label": "Image Choice",
    "questionType": "image_choice",
    "useWhen": "The answer is recognised by sight (tools, signs, products).",
    "generationRules": [
      "3-4 images with alt text",
      "labels max 3 words"
    ],
    "requiredFields": [
      "imageOptions",
      "correctIndex"
    ],
    "scoring": "Points if the correct image id (correctIndex) is chosen.",
    "autoGraded": true,
    "feedback": {
      "correct": "Right. {{explanation}}",
      "wrong": "Not quite. The answer is {{correctSummary}}. {{explanation}}"
    },
    "accessibility": "Every image has alt text read aloud; labels shown under images.",
    "example": {
      "id": "q1",
      "type": "image_choice",
      "prompt": "Which tool undoes a wrong stitch?",
      "points": 1,
      "imageOptions": [
        {
          "id": "a",
          "label": "Seam ripper",
          "alt": "Small pointed tool with a red ball"
        },
        {
          "id": "b",
          "label": "Tape measure",
          "alt": "Yellow flexible tape"
        },
        {
          "id": "c",
          "label": "Chalk",
          "alt": "Flat blue chalk"
        },
        {
          "id": "d",
          "label": "Thimble",
          "alt": "Metal finger cap"
        }
      ],
      "correctIndex": 0,
      "explanation": "The seam ripper cuts stitches without cutting fabric.",
      "images": {
        "a": {
          "kind": "image",
          "source": "sourced",
          "aspectRatio": "1:1",
          "alt": "Seam ripper",
          "searchQuery": "seam ripper sewing tool",
          "licenceNote": "Licensed stock photo (Pexels/Unsplash licence) or Peebee-owned photo; keep attribution."
        },
        "b": {
          "kind": "image",
          "source": "sourced",
          "aspectRatio": "1:1",
          "alt": "Yellow tape measure",
          "searchQuery": "tailor tape measure",
          "licenceNote": "Licensed stock photo (Pexels/Unsplash licence) or Peebee-owned photo; keep attribution."
        },
        "c": {
          "kind": "image",
          "source": "sourced",
          "aspectRatio": "1:1",
          "alt": "Flat tailor's chalk",
          "searchQuery": "tailor chalk",
          "licenceNote": "Licensed stock photo (Pexels/Unsplash licence) or Peebee-owned photo; keep attribution."
        },
        "d": {
          "kind": "image",
          "source": "sourced",
          "aspectRatio": "1:1",
          "alt": "Metal thimble",
          "searchQuery": "sewing thimble",
          "licenceNote": "Licensed stock photo (Pexels/Unsplash licence) or Peebee-owned photo; keep attribution."
        }
      }
    }
  },
  {
    "quizTemplateId": "match_pairs",
    "number": "05",
    "label": "Match Pairs",
    "questionType": "matching",
    "useWhen": "Linking terms to meanings or causes to results.",
    "generationRules": [
      "3-6 pairs",
      "each side max 6 words"
    ],
    "requiredFields": [
      "pairs"
    ],
    "scoring": "Points when every pair matches; partial feedback per pair.",
    "autoGraded": true,
    "feedback": {
      "correct": "Right. {{explanation}}",
      "wrong": "Not quite. The answer is {{correctSummary}}. {{explanation}}"
    },
    "accessibility": "Tap-to-pair (no drag needed); pairs announced as matched.",
    "example": {
      "id": "q1",
      "type": "matching",
      "prompt": "Match each word to its meaning.",
      "points": 3,
      "pairs": [
        {
          "left": "Float",
          "right": "Cash and e-value ready"
        },
        {
          "left": "Commission",
          "right": "What the network pays you"
        },
        {
          "left": "Aggregator",
          "right": "Supplies agents with float"
        }
      ]
    }
  },
  {
    "quizTemplateId": "sort_into_groups",
    "number": "06",
    "label": "Sort into Groups",
    "questionType": "classification",
    "useWhen": "Learners group items into 2-4 categories.",
    "generationRules": [
      "2-3 categories",
      "4-8 items"
    ],
    "requiredFields": [
      "categories",
      "itemsToClassify"
    ],
    "scoring": "Points when every item is in its correctCategory.",
    "autoGraded": true,
    "feedback": {
      "correct": "Right. {{explanation}}",
      "wrong": "Not quite. The answer is {{correctSummary}}. {{explanation}}"
    },
    "accessibility": "Each item has a category picker (bottom sheet) as a non-drag alternative.",
    "example": {
      "id": "q1",
      "type": "classification",
      "prompt": "Sort each cost.",
      "points": 2,
      "categories": [
        "Fixed",
        "Changes with sales"
      ],
      "itemsToClassify": [
        {
          "id": "i1",
          "label": "Shop rent",
          "correctCategory": "Fixed"
        },
        {
          "id": "i2",
          "label": "Chicken feed",
          "correctCategory": "Changes with sales"
        },
        {
          "id": "i3",
          "label": "Trading licence",
          "correctCategory": "Fixed"
        },
        {
          "id": "i4",
          "label": "Egg trays",
          "correctCategory": "Changes with sales"
        }
      ]
    }
  },
  {
    "quizTemplateId": "order_steps",
    "number": "07",
    "label": "Order the Steps",
    "questionType": "ordering",
    "useWhen": "A procedure must be done in sequence.",
    "generationRules": [
      "4-6 steps, options listed in correct order (shuffled at runtime)"
    ],
    "requiredFields": [
      "options"
    ],
    "scoring": "Points when the order matches exactly.",
    "autoGraded": true,
    "feedback": {
      "correct": "Right. {{explanation}}",
      "wrong": "Not quite. The answer is {{correctSummary}}. {{explanation}}"
    },
    "accessibility": "Up/down buttons on each row; no drag needed.",
    "example": {
      "id": "q1",
      "type": "ordering",
      "prompt": "Put these steps in order.",
      "points": 2,
      "options": [
        "Dial *165#",
        "Choose Send Money",
        "Enter number",
        "Check the name",
        "Enter PIN"
      ]
    }
  },
  {
    "quizTemplateId": "fill_blank",
    "number": "08",
    "label": "Fill in the Blank",
    "questionType": "fill_blank",
    "useWhen": "Recall of one key word or number.",
    "generationRules": [
      "one blank shown as ____",
      "accepted lists spelling variants"
    ],
    "requiredFields": [
      "accepted"
    ],
    "scoring": "Points if answer matches any accepted (case-insensitive, trimmed).",
    "autoGraded": true,
    "feedback": {
      "correct": "Right. {{explanation}}",
      "wrong": "Not quite. The answer is {{correctSummary}}. {{explanation}}"
    },
    "accessibility": "Large input, voice dictation allowed.",
    "example": {
      "id": "q1",
      "type": "fill_blank",
      "prompt": "One nest box for every ____ hens.",
      "points": 1,
      "accepted": [
        "5",
        "five"
      ],
      "allowDictation": true,
      "explanation": "About 5 hens share one nest box."
    }
  },
  {
    "quizTemplateId": "short_answer",
    "number": "09",
    "label": "Short Answer",
    "questionType": "short_answer",
    "useWhen": "A short free answer with a few acceptable forms.",
    "generationRules": [
      "answer 1-4 words",
      "3-6 accepted variants"
    ],
    "requiredFields": [
      "accepted"
    ],
    "scoring": "Points if any accepted string matches.",
    "autoGraded": true,
    "feedback": {
      "correct": "Right. {{explanation}}",
      "wrong": "Not quite. The answer is {{correctSummary}}. {{explanation}}"
    },
    "accessibility": "Voice dictation; answer read back before submit.",
    "example": {
      "id": "q1",
      "type": "short_answer",
      "prompt": "What USSD code opens MTN MoMo?",
      "points": 1,
      "accepted": [
        "*165#",
        "165"
      ],
      "explanation": "MTN MoMo uses *165#."
    }
  },
  {
    "quizTemplateId": "ugx_calculation",
    "number": "10",
    "label": "UGX Calculation",
    "questionType": "numerical",
    "useWhen": "A money sum in shillings.",
    "generationRules": [
      "realistic local prices",
      "unit 'UGX'",
      "tolerance 0 unless rounding"
    ],
    "requiredFields": [
      "numericAnswer"
    ],
    "scoring": "Points if |answer − numericAnswer| ≤ tolerance.",
    "autoGraded": true,
    "feedback": {
      "correct": "Right. {{explanation}}",
      "wrong": "Not quite. The answer is {{correctSummary}}. {{explanation}}"
    },
    "accessibility": "Number keypad, thousands separators shown, amount right-aligned.",
    "example": {
      "id": "q1",
      "type": "numerical",
      "prompt": "You sell 6 trays at UGX 12,000 each. Total?",
      "points": 1,
      "numericAnswer": 72000,
      "numericTolerance": 0,
      "unit": "UGX",
      "hint": "6 × 12,000",
      "explanation": "6 × 12,000 = UGX 72,000."
    }
  },
  {
    "quizTemplateId": "label_diagram",
    "number": "11",
    "label": "Label the Diagram",
    "questionType": "diagram_label",
    "useWhen": "Naming parts of an object or picture.",
    "generationRules": [
      "3-5 targets",
      "accepted lists variants"
    ],
    "requiredFields": [
      "diagramTargets"
    ],
    "scoring": "Points when all labels match; per-target feedback.",
    "autoGraded": true,
    "feedback": {
      "correct": "Right. {{explanation}}",
      "wrong": "Not quite. The answer is {{correctSummary}}. {{explanation}}"
    },
    "accessibility": "Each target is a numbered field; image is optional.",
    "example": {
      "id": "q1",
      "type": "diagram_label",
      "prompt": "Name the numbered parts.",
      "points": 3,
      "stimulus": "Side view of a motorcycle with points 1-3.",
      "diagramTargets": [
        {
          "id": "t1",
          "label": "1",
          "accepted": [
            "front brake",
            "brake"
          ]
        },
        {
          "id": "t2",
          "label": "2",
          "accepted": [
            "mirror"
          ]
        },
        {
          "id": "t3",
          "label": "3",
          "accepted": [
            "chain"
          ]
        }
      ],
      "images": {
        "diagram": {
          "kind": "image",
          "source": "ai_generated",
          "aspectRatio": "4:3",
          "alt": "Motorcycle side view with points 1 to 3",
          "prompt": "Diagram-style illustration of a motorcycle side view with numbered markers 1, 2, 3 on the front brake, mirror and chain"
        }
      }
    }
  },
  {
    "quizTemplateId": "read_the_evidence",
    "number": "12",
    "label": "Read the Evidence",
    "questionType": "evidence_interpretation",
    "useWhen": "Interpreting a receipt, record, SMS or document.",
    "generationRules": [
      "stimulus is the evidence, max 50 words",
      "3-4 options"
    ],
    "requiredFields": [
      "options",
      "correctIndex",
      "stimulus"
    ],
    "scoring": "Points if correctIndex chosen.",
    "autoGraded": true,
    "feedback": {
      "correct": "Right. {{explanation}}",
      "wrong": "Not quite. The answer is {{correctSummary}}. {{explanation}}"
    },
    "accessibility": "Evidence shown in a readable card above the question.",
    "example": {
      "id": "q1",
      "type": "evidence_interpretation",
      "prompt": "Is this a real MoMo payment?",
      "stimulus": "From: 0772 xxx 401 — 'You have received UGX 85,000 from JOHN. New balance UGX 1,250,000.'",
      "points": 2,
      "options": [
        "Yes, it has a balance",
        "No, it came from a normal number",
        "Yes, it has a name"
      ],
      "correctIndex": 1,
      "explanation": "Real messages come from the network name, and show in your own balance."
    }
  },
  {
    "quizTemplateId": "multi_step_problem",
    "number": "13",
    "label": "Multi-step Problem",
    "questionType": "multi_step",
    "useWhen": "A problem solved in 2-4 linked steps.",
    "generationRules": [
      "2-4 stepPrompts",
      "each step one number or word"
    ],
    "requiredFields": [
      "stepPrompts"
    ],
    "scoring": "Points when all steps correct; feedback per step.",
    "autoGraded": true,
    "feedback": {
      "correct": "Right. {{explanation}}",
      "wrong": "Not quite. The answer is {{correctSummary}}. {{explanation}}"
    },
    "accessibility": "One step per screen section with its own field.",
    "example": {
      "id": "q1",
      "type": "multi_step",
      "prompt": "Price a uniform.",
      "stimulus": "Fabric UGX 12,000, buttons UGX 3,000, labour UGX 15,000.",
      "points": 3,
      "stepPrompts": [
        {
          "id": "s1",
          "prompt": "Materials total (UGX)",
          "accepted": [
            "15000",
            "15,000"
          ]
        },
        {
          "id": "s2",
          "prompt": "Final price (UGX)",
          "accepted": [
            "30000",
            "30,000"
          ]
        }
      ]
    }
  },
  {
    "quizTemplateId": "priority_first",
    "number": "14",
    "label": "Priority First",
    "questionType": "scenario_priority",
    "useWhen": "Deciding what to do FIRST in an urgent situation.",
    "generationRules": [
      "stimulus sets the scene, max 30 words",
      "3-4 actions that are all sensible; only one must come first",
      "correctIndex = the first action"
    ],
    "requiredFields": [
      "options",
      "correctIndex"
    ],
    "scoring": "All-or-nothing: points if the top-priority action (correctIndex) is chosen.",
    "autoGraded": true,
    "feedback": {
      "correct": "Right. {{explanation}}",
      "wrong": "Not quite. The answer is {{correctSummary}}. {{explanation}}"
    },
    "accessibility": "Scene card read aloud first; options as large cards.",
    "example": {
      "id": "q1",
      "type": "scenario_priority",
      "prompt": "A boda crash happens in front of you. What do you do first?",
      "stimulus": "A rider is on the ground. Traffic is still moving.",
      "points": 2,
      "options": [
        "Make the scene safe",
        "Call 999",
        "Check breathing",
        "Lift the rider up"
      ],
      "correctIndex": 0,
      "hint": "Protect yourself and others before helping.",
      "explanation": "Make the scene safe first, so nobody else is hit. Then call 999 and check breathing."
    }
  },
  {
    "quizTemplateId": "explain_your_answer",
    "number": "15",
    "label": "Explain Your Answer",
    "questionType": "extended_response",
    "useWhen": "Learners explain reasoning in their own words; reviewed by an educator.",
    "generationRules": [
      "minWords 20-40, maxWords 120",
      "3 rubric criteria"
    ],
    "requiredFields": [
      "rubricCriteria"
    ],
    "scoring": "Educator scores with rubricCriteria; not auto-graded.",
    "autoGraded": false,
    "feedback": {
      "correct": "Right. {{explanation}}",
      "wrong": "Sent for review. You will see feedback from your teacher."
    },
    "accessibility": "Voice dictation allowed; word counter.",
    "example": {
      "id": "q1",
      "type": "extended_response",
      "prompt": "Why should you keep shop money separate from home money?",
      "points": 4,
      "minWords": 20,
      "maxWords": 120,
      "allowDictation": true,
      "rubricCriteria": [
        "Names profit tracking",
        "Gives an example",
        "Clear and short"
      ]
    }
  },
  {
    "quizTemplateId": "say_the_phrase",
    "number": "16",
    "label": "Say the Phrase",
    "questionType": "spoken_performance",
    "useWhen": "Practising a spoken greeting or customer phrase.",
    "generationRules": [
      "consent required",
      "1 short phrase",
      "rubric 2-3 criteria"
    ],
    "requiredFields": [
      "requiresConsent",
      "rubricCriteria"
    ],
    "scoring": "Educator or self review using rubric.",
    "autoGraded": false,
    "feedback": {
      "correct": "Right. {{explanation}}",
      "wrong": "Sent for review. You will see feedback from your teacher."
    },
    "accessibility": "Text alternative allowed if recording is impossible.",
    "example": {
      "id": "q1",
      "type": "spoken_performance",
      "prompt": "Greet a customer in Luganda and offer help.",
      "points": 2,
      "requiresConsent": true,
      "rubricCriteria": [
        "Polite greeting",
        "Offers help clearly"
      ]
    }
  },
  {
    "quizTemplateId": "photo_evidence",
    "number": "17",
    "label": "Photo Evidence",
    "questionType": "practical_portfolio",
    "useWhen": "Learners submit a photo of real work (garment, poultry house).",
    "generationRules": [
      "clear task",
      "consent required",
      "rubric 2-4 criteria"
    ],
    "requiredFields": [
      "requiresConsent",
      "rubricCriteria"
    ],
    "scoring": "Reviewed by educator with rubric.",
    "autoGraded": false,
    "feedback": {
      "correct": "Right. {{explanation}}",
      "wrong": "Sent for review. You will see feedback from your teacher."
    },
    "accessibility": "Describe-in-words alternative to a photo.",
    "example": {
      "id": "q1",
      "type": "practical_portfolio",
      "prompt": "Upload a photo of your finished hem.",
      "points": 4,
      "requiresConsent": true,
      "rubricCriteria": [
        "Straight line",
        "Even stitches",
        "Neat finish"
      ]
    }
  },
  {
    "quizTemplateId": "best_next_step",
    "number": "18",
    "label": "Best Next Step",
    "questionType": "single",
    "useWhen": "A situation where learners choose the best action now.",
    "generationRules": [
      "stimulus is the situation, max 35 words",
      "3 options, all plausible"
    ],
    "requiredFields": [
      "options",
      "correctIndex"
    ],
    "scoring": "All-or-nothing.",
    "autoGraded": true,
    "feedback": {
      "correct": "Right. {{explanation}}",
      "wrong": "Not quite. The answer is {{correctSummary}}. {{explanation}}"
    },
    "accessibility": "Situation card read aloud first.",
    "example": {
      "id": "q1",
      "type": "single",
      "prompt": "What should you do next?",
      "stimulus": "It is 2 pm. Your cash is UGX 80,000 and customers keep asking to withdraw.",
      "points": 1,
      "options": [
        "Close the shop",
        "Swap e-value for cash with your aggregator",
        "Tell customers to come tomorrow"
      ],
      "correctIndex": 1,
      "explanation": "Rebalance float so you keep serving.",
      "images": {
        "stimulus": {
          "kind": "image",
          "source": "ai_generated",
          "aspectRatio": "1:1",
          "alt": "Agent with an almost empty cash drawer",
          "prompt": "Illustration of a mobile money agent looking at a nearly empty cash drawer, queue outside, no text"
        }
      }
    }
  },
  {
    "quizTemplateId": "odd_one_out",
    "number": "19",
    "label": "Odd One Out",
    "questionType": "single",
    "useWhen": "Testing category understanding.",
    "generationRules": [
      "4 options, one does not belong",
      "explanation names the group"
    ],
    "requiredFields": [
      "options",
      "correctIndex"
    ],
    "scoring": "All-or-nothing.",
    "autoGraded": true,
    "feedback": {
      "correct": "Right. {{explanation}}",
      "wrong": "Not quite. The answer is {{correctSummary}}. {{explanation}}"
    },
    "accessibility": "Options in 2×2 grid of equal tiles.",
    "example": {
      "id": "q1",
      "type": "single",
      "prompt": "Which is NOT a poultry disease?",
      "points": 1,
      "options": [
        "Newcastle",
        "Gumboro",
        "Coccidiosis",
        "Malaria"
      ],
      "correctIndex": 3,
      "explanation": "Malaria affects people; the others affect chickens."
    }
  },
  {
    "quizTemplateId": "spot_the_mistake",
    "number": "20",
    "label": "Spot the Mistake",
    "questionType": "single",
    "useWhen": "Finding the error in worked steps or a record.",
    "generationRules": [
      "stimulus shows 3-4 numbered lines with one error",
      "options name the lines"
    ],
    "requiredFields": [
      "options",
      "correctIndex"
    ],
    "scoring": "All-or-nothing.",
    "autoGraded": true,
    "feedback": {
      "correct": "Right. {{explanation}}",
      "wrong": "Not quite. The answer is {{correctSummary}}. {{explanation}}"
    },
    "accessibility": "Lines numbered and read aloud.",
    "example": {
      "id": "q1",
      "type": "single",
      "prompt": "Which line is wrong?",
      "stimulus": "1) 5 trays × 12,000 = 60,000\n2) Feed cost = 25,000\n3) Profit = 60,000 + 25,000 = 85,000",
      "points": 1,
      "options": [
        "Line 1",
        "Line 2",
        "Line 3"
      ],
      "correctIndex": 2,
      "explanation": "Profit is sales minus costs: 35,000."
    }
  },
  {
    "quizTemplateId": "scenario_judgement",
    "number": "21",
    "label": "Scenario Judgement",
    "questionType": "single",
    "useWhen": "Judging if an action in a story was right.",
    "generationRules": [
      "stimulus: who did what, max 40 words",
      "options: good / risky / wrong with reasons"
    ],
    "requiredFields": [
      "options",
      "correctIndex"
    ],
    "scoring": "All-or-nothing.",
    "autoGraded": true,
    "feedback": {
      "correct": "Right. {{explanation}}",
      "wrong": "Not quite. The answer is {{correctSummary}}. {{explanation}}"
    },
    "accessibility": "Story card then options.",
    "example": {
      "id": "q1",
      "type": "single",
      "prompt": "Was Peter right?",
      "stimulus": "Peter gave his agent PIN to his new shop helper so she can serve customers when he is away.",
      "points": 1,
      "options": [
        "Yes, it saves time",
        "No, the PIN must stay private",
        "Yes, if she is family"
      ],
      "correctIndex": 1,
      "explanation": "Your PIN protects your float. Give staff their own login if available.",
      "images": {
        "stimulus": {
          "kind": "image",
          "source": "ai_generated",
          "aspectRatio": "1:1",
          "alt": "Shop owner handing a phone to a helper",
          "prompt": "Illustration of a shop owner handing his phone to a young helper behind a counter, no text"
        }
      }
    }
  },
  {
    "quizTemplateId": "myth_or_fact",
    "number": "22",
    "label": "Myth or Fact",
    "questionType": "true_false",
    "useWhen": "Correcting a common belief.",
    "generationRules": [
      "prompt is the belief",
      "explanation gives the fact"
    ],
    "requiredFields": [
      "answerBool"
    ],
    "scoring": "Fact = true, Myth = false.",
    "autoGraded": true,
    "feedback": {
      "correct": "Right. {{explanation}}",
      "wrong": "Not quite. The answer is {{correctSummary}}. {{explanation}}"
    },
    "accessibility": "Buttons labelled Myth / Fact with icons.",
    "example": {
      "id": "q1",
      "type": "true_false",
      "prompt": "Fact or myth: eggs from vaccinated hens are unsafe.",
      "points": 1,
      "answerBool": false,
      "explanation": "Myth. They are safe to eat and sell."
    }
  },
  {
    "quizTemplateId": "safe_or_unsafe",
    "number": "23",
    "label": "Safe or Unsafe",
    "questionType": "classification",
    "useWhen": "Sorting practices by safety.",
    "generationRules": [
      "categories exactly Safe / Unsafe",
      "4-6 items"
    ],
    "requiredFields": [
      "categories",
      "itemsToClassify"
    ],
    "scoring": "All items correct.",
    "autoGraded": true,
    "feedback": {
      "correct": "Right. {{explanation}}",
      "wrong": "Not quite. The answer is {{correctSummary}}. {{explanation}}"
    },
    "accessibility": "Each item has Safe/Unsafe buttons.",
    "example": {
      "id": "q1",
      "type": "classification",
      "prompt": "Safe or unsafe?",
      "points": 2,
      "categories": [
        "Safe",
        "Unsafe"
      ],
      "itemsToClassify": [
        {
          "id": "i1",
          "label": "Riding with lights at night",
          "correctCategory": "Safe"
        },
        {
          "id": "i2",
          "label": "Using phone while riding",
          "correctCategory": "Unsafe"
        },
        {
          "id": "i3",
          "label": "Three passengers",
          "correctCategory": "Unsafe"
        },
        {
          "id": "i4",
          "label": "Checking brakes daily",
          "correctCategory": "Safe"
        }
      ]
    }
  },
  {
    "quizTemplateId": "timeline_order",
    "number": "24",
    "label": "Timeline Order",
    "questionType": "ordering",
    "useWhen": "Ordering events by time (weeks, seasons, history).",
    "generationRules": [
      "options include the time words",
      "4-6 events"
    ],
    "requiredFields": [
      "options"
    ],
    "scoring": "Exact order.",
    "autoGraded": true,
    "feedback": {
      "correct": "Right. {{explanation}}",
      "wrong": "Not quite. The answer is {{correctSummary}}. {{explanation}}"
    },
    "accessibility": "Up/down buttons.",
    "example": {
      "id": "q1",
      "type": "ordering",
      "prompt": "Order the broiler cycle.",
      "points": 2,
      "options": [
        "Day 1: chicks arrive",
        "Day 7: Newcastle vaccine",
        "Week 3: grower feed",
        "Week 6: sell"
      ]
    }
  },
  {
    "quizTemplateId": "cloze_passage",
    "number": "25",
    "label": "Cloze Passage",
    "questionType": "multi_step",
    "useWhen": "A short paragraph with 2-4 blanks.",
    "generationRules": [
      "stimulus holds the passage with [1],[2]…",
      "one stepPrompt per blank"
    ],
    "requiredFields": [
      "stepPrompts"
    ],
    "scoring": "All blanks correct; feedback per blank.",
    "autoGraded": true,
    "feedback": {
      "correct": "Right. {{explanation}}",
      "wrong": "Not quite. The answer is {{correctSummary}}. {{explanation}}"
    },
    "accessibility": "Each blank is a labelled field below the passage.",
    "example": {
      "id": "q1",
      "type": "multi_step",
      "prompt": "Fill the blanks.",
      "stimulus": "A withdrawal uses your [1]. A deposit uses your [2].",
      "points": 2,
      "stepPrompts": [
        {
          "id": "b1",
          "prompt": "[1]",
          "accepted": [
            "cash"
          ]
        },
        {
          "id": "b2",
          "prompt": "[2]",
          "accepted": [
            "e-value",
            "float",
            "phone float",
            "evalue"
          ]
        }
      ]
    }
  },
  {
    "quizTemplateId": "vocabulary_match",
    "number": "26",
    "label": "Vocabulary Match",
    "questionType": "matching",
    "useWhen": "English terms to local-language words.",
    "generationRules": [
      "3-5 pairs",
      "mark local words for review"
    ],
    "requiredFields": [
      "pairs"
    ],
    "scoring": "All pairs.",
    "autoGraded": true,
    "feedback": {
      "correct": "Right. {{explanation}}",
      "wrong": "Not quite. The answer is {{correctSummary}}. {{explanation}}"
    },
    "accessibility": "Tap-to-pair; audio optional.",
    "example": {
      "id": "q1",
      "type": "matching",
      "prompt": "Match English to Luganda.",
      "points": 3,
      "pairs": [
        {
          "left": "Price",
          "right": "Omuwendo"
        },
        {
          "left": "Profit",
          "right": "Amagoba"
        },
        {
          "left": "Debt",
          "right": "Ebbanja"
        }
      ]
    }
  },
  {
    "quizTemplateId": "cause_and_effect",
    "number": "27",
    "label": "Cause and Effect",
    "questionType": "matching",
    "useWhen": "Linking causes to results.",
    "generationRules": [
      "3-5 pairs",
      "cause left, effect right"
    ],
    "requiredFields": [
      "pairs"
    ],
    "scoring": "All pairs.",
    "autoGraded": true,
    "feedback": {
      "correct": "Right. {{explanation}}",
      "wrong": "Not quite. The answer is {{correctSummary}}. {{explanation}}"
    },
    "accessibility": "Tap-to-pair.",
    "example": {
      "id": "q1",
      "type": "matching",
      "prompt": "Match the cause to the effect.",
      "points": 3,
      "pairs": [
        {
          "left": "Wet litter",
          "right": "Coccidiosis"
        },
        {
          "left": "Cold brooder",
          "right": "Chicks huddle"
        },
        {
          "left": "Overcrowding",
          "right": "Fewer eggs"
        }
      ]
    }
  },
  {
    "quizTemplateId": "checklist_select",
    "number": "28",
    "label": "Checklist Select",
    "questionType": "multiple",
    "useWhen": "Which items belong on a checklist.",
    "generationRules": [
      "5-6 items, 3-4 correct"
    ],
    "requiredFields": [
      "options",
      "correctIndexes"
    ],
    "scoring": "Exact set.",
    "autoGraded": true,
    "feedback": {
      "correct": "Right. {{explanation}}",
      "wrong": "Not quite. The answer is {{correctSummary}}. {{explanation}}"
    },
    "accessibility": "Toggle cards.",
    "example": {
      "id": "q1",
      "type": "multiple",
      "prompt": "What do you check before every ride? Choose all that apply.",
      "points": 2,
      "options": [
        "Brakes",
        "Lights",
        "Radio",
        "Tyres",
        "Seat colour"
      ],
      "correctIndexes": [
        0,
        1,
        3
      ]
    }
  },
  {
    "quizTemplateId": "read_the_table",
    "number": "29",
    "label": "Read the Table",
    "questionType": "numerical",
    "useWhen": "Reading a number from a small table or chart.",
    "generationRules": [
      "stimulus is a 3-5 row table",
      "answer comes straight from it or one step"
    ],
    "requiredFields": [
      "numericAnswer"
    ],
    "scoring": "Numeric match.",
    "autoGraded": true,
    "feedback": {
      "correct": "Right. {{explanation}}",
      "wrong": "Not quite. The answer is {{correctSummary}}. {{explanation}}"
    },
    "accessibility": "Table rendered as list rows; values right-aligned.",
    "example": {
      "id": "q1",
      "type": "numerical",
      "prompt": "How many trays in total from Monday to Wednesday?",
      "stimulus": "Mon: 12 trays\nTue: 11 trays\nWed: 13 trays",
      "points": 1,
      "numericAnswer": 36,
      "numericTolerance": 0,
      "unit": "trays"
    }
  },
  {
    "quizTemplateId": "estimate_in_range",
    "number": "30",
    "label": "Estimate in Range",
    "questionType": "numerical",
    "useWhen": "Estimating where exact answers vary.",
    "generationRules": [
      "tolerance 5-15% of answer",
      "say 'about' in prompt"
    ],
    "requiredFields": [
      "numericAnswer"
    ],
    "scoring": "Within tolerance.",
    "autoGraded": true,
    "feedback": {
      "correct": "Right. {{explanation}}",
      "wrong": "Not quite. The answer is {{correctSummary}}. {{explanation}}"
    },
    "accessibility": "Slider with steppers as an alternative to typing.",
    "example": {
      "id": "q1",
      "type": "numerical",
      "prompt": "About how many kg of feed do 100 layers eat a day?",
      "points": 1,
      "numericAnswer": 12,
      "numericTolerance": 2,
      "unit": "kg",
      "hint": "About 120 g per bird.",
      "explanation": "100 × 0.12 kg ≈ 12 kg."
    }
  },
  {
    "quizTemplateId": "unit_conversion",
    "number": "31",
    "label": "Unit Conversion",
    "questionType": "numerical",
    "useWhen": "Converting units (cm↔m, g↔kg, trays↔eggs).",
    "generationRules": [
      "state both units",
      "one conversion step"
    ],
    "requiredFields": [
      "numericAnswer"
    ],
    "scoring": "Numeric match.",
    "autoGraded": true,
    "feedback": {
      "correct": "Right. {{explanation}}",
      "wrong": "Not quite. The answer is {{correctSummary}}. {{explanation}}"
    },
    "accessibility": "Unit shown next to field.",
    "example": {
      "id": "q1",
      "type": "numerical",
      "prompt": "A dress needs 250 cm of fabric. How many metres?",
      "points": 1,
      "numericAnswer": 2.5,
      "numericTolerance": 0,
      "unit": "m"
    }
  },
  {
    "quizTemplateId": "profit_percent",
    "number": "32",
    "label": "Profit Percent",
    "questionType": "numerical",
    "useWhen": "Calculating margin or mark-up percentages.",
    "generationRules": [
      "round answers to whole %",
      "tolerance 1"
    ],
    "requiredFields": [
      "numericAnswer"
    ],
    "scoring": "Within 1%.",
    "autoGraded": true,
    "feedback": {
      "correct": "Right. {{explanation}}",
      "wrong": "Not quite. The answer is {{correctSummary}}. {{explanation}}"
    },
    "accessibility": "% shown next to field.",
    "example": {
      "id": "q1",
      "type": "numerical",
      "prompt": "You buy a bag for UGX 20,000 and sell for UGX 25,000. Mark-up %?",
      "points": 2,
      "numericAnswer": 25,
      "numericTolerance": 1,
      "unit": "%",
      "explanation": "5,000 ÷ 20,000 = 25%."
    }
  },
  {
    "quizTemplateId": "best_reply",
    "number": "33",
    "label": "Best Reply",
    "questionType": "single",
    "useWhen": "Choosing what to say to a customer or official.",
    "generationRules": [
      "stimulus is the other person's line",
      "3 reply options"
    ],
    "requiredFields": [
      "options",
      "correctIndex"
    ],
    "scoring": "All-or-nothing.",
    "autoGraded": true,
    "feedback": {
      "correct": "Right. {{explanation}}",
      "wrong": "Not quite. The answer is {{correctSummary}}. {{explanation}}"
    },
    "accessibility": "Speech bubble shown; replies as cards.",
    "example": {
      "id": "q1",
      "type": "single",
      "prompt": "What do you say?",
      "stimulus": "Customer: 'Your price is too high. The next shop sells for less.'",
      "points": 1,
      "options": [
        "Then go there.",
        "Let me show you why ours lasts longer.",
        "Okay, take it free."
      ],
      "correctIndex": 1
    }
  },
  {
    "quizTemplateId": "answer_and_reason",
    "number": "34",
    "label": "Answer and Reason",
    "questionType": "single",
    "useWhen": "Checking both the answer and the reason (two-tier).",
    "generationRules": [
      "each option = answer + because …",
      "only one fully correct"
    ],
    "requiredFields": [
      "options",
      "correctIndex"
    ],
    "scoring": "All-or-nothing.",
    "autoGraded": true,
    "feedback": {
      "correct": "Right. {{explanation}}",
      "wrong": "Not quite. The answer is {{correctSummary}}. {{explanation}}"
    },
    "accessibility": "Options are full sentences.",
    "example": {
      "id": "q1",
      "type": "single",
      "prompt": "In rain, should you brake earlier?",
      "points": 1,
      "options": [
        "Yes, because wet roads need more distance",
        "No, because brakes work better wet",
        "Yes, because rain is cold"
      ],
      "correctIndex": 0
    }
  },
  {
    "quizTemplateId": "case_question",
    "number": "35",
    "label": "Case Question",
    "questionType": "evidence_interpretation",
    "useWhen": "A short local case study followed by one key question.",
    "generationRules": [
      "stimulus case max 60 words with numbers",
      "3-4 options"
    ],
    "requiredFields": [
      "options",
      "correctIndex",
      "stimulus"
    ],
    "scoring": "All-or-nothing.",
    "autoGraded": true,
    "feedback": {
      "correct": "Right. {{explanation}}",
      "wrong": "Not quite. The answer is {{correctSummary}}. {{explanation}}"
    },
    "accessibility": "Case in an expandable card.",
    "example": {
      "id": "q1",
      "type": "evidence_interpretation",
      "prompt": "Why can't Nakato repay?",
      "stimulus": "Nakato sells 120 trays a month at UGX 11,000 (UGX 1,320,000). Feed costs UGX 2,100,000 a month. Loan repayment UGX 450,000.",
      "points": 2,
      "options": [
        "Eggs too cheap only",
        "Feed costs more than sales",
        "The SACCO is unfair"
      ],
      "correctIndex": 1,
      "images": {
        "stimulus": {
          "kind": "image",
          "source": "ai_generated",
          "aspectRatio": "1:1",
          "alt": "Nakato with her egg trays",
          "prompt": "Portrait illustration of a Ugandan woman poultry farmer with stacked egg trays, no text"
        }
      }
    }
  },
  {
    "quizTemplateId": "tool_identification",
    "number": "36",
    "label": "Tool Identification",
    "questionType": "image_choice",
    "useWhen": "Identifying the right tool, part or product by picture.",
    "generationRules": [
      "4 images",
      "alt text for each"
    ],
    "requiredFields": [
      "imageOptions",
      "correctIndex"
    ],
    "scoring": "All-or-nothing.",
    "autoGraded": true,
    "feedback": {
      "correct": "Right. {{explanation}}",
      "wrong": "Not quite. The answer is {{correctSummary}}. {{explanation}}"
    },
    "accessibility": "Alt text read; labels visible.",
    "example": {
      "id": "q1",
      "type": "image_choice",
      "prompt": "Which keeps day-old chicks warm?",
      "points": 1,
      "imageOptions": [
        {
          "id": "a",
          "label": "Brooder lamp",
          "alt": "Red heat lamp"
        },
        {
          "id": "b",
          "label": "Feeder",
          "alt": "Round plastic feeder"
        },
        {
          "id": "c",
          "label": "Footbath",
          "alt": "Shallow tray"
        },
        {
          "id": "d",
          "label": "Egg tray",
          "alt": "Paper tray"
        }
      ],
      "correctIndex": 0,
      "images": {
        "a": {
          "kind": "image",
          "source": "sourced",
          "aspectRatio": "1:1",
          "alt": "Red brooder heat lamp",
          "searchQuery": "poultry brooder heat lamp",
          "licenceNote": "Licensed stock photo (Pexels/Unsplash licence) or Peebee-owned photo; keep attribution."
        },
        "b": {
          "kind": "image",
          "source": "sourced",
          "aspectRatio": "1:1",
          "alt": "Round plastic feeder",
          "searchQuery": "chicken feeder plastic",
          "licenceNote": "Licensed stock photo (Pexels/Unsplash licence) or Peebee-owned photo; keep attribution."
        },
        "c": {
          "kind": "image",
          "source": "sourced",
          "aspectRatio": "1:1",
          "alt": "Shallow footbath tray",
          "searchQuery": "farm footbath tray",
          "licenceNote": "Licensed stock photo (Pexels/Unsplash licence) or Peebee-owned photo; keep attribution."
        },
        "d": {
          "kind": "image",
          "source": "sourced",
          "aspectRatio": "1:1",
          "alt": "Paper egg tray",
          "searchQuery": "paper egg tray",
          "licenceNote": "Licensed stock photo (Pexels/Unsplash licence) or Peebee-owned photo; keep attribution."
        }
      }
    }
  },
  {
    "quizTemplateId": "fill_the_form",
    "number": "37",
    "label": "Fill the Form",
    "questionType": "multi_step",
    "useWhen": "Completing a receipt, form or record correctly.",
    "generationRules": [
      "stimulus describes the transaction",
      "2-4 fields"
    ],
    "requiredFields": [
      "stepPrompts"
    ],
    "scoring": "All fields correct.",
    "autoGraded": true,
    "feedback": {
      "correct": "Right. {{explanation}}",
      "wrong": "Not quite. The answer is {{correctSummary}}. {{explanation}}"
    },
    "accessibility": "Each field labelled like the real form.",
    "example": {
      "id": "q1",
      "type": "multi_step",
      "prompt": "Fill in the record.",
      "stimulus": "Sarah deposits UGX 150,000 at 10:30 am.",
      "points": 2,
      "stepPrompts": [
        {
          "id": "f1",
          "prompt": "Type (deposit/withdraw)",
          "accepted": [
            "deposit"
          ]
        },
        {
          "id": "f2",
          "prompt": "Amount (UGX)",
          "accepted": [
            "150000",
            "150,000"
          ]
        }
      ]
    }
  },
  {
    "quizTemplateId": "reflection_rubric",
    "number": "38",
    "label": "Reflection with Rubric",
    "questionType": "extended_response",
    "useWhen": "Ungraded personal reflection reviewed against a light rubric.",
    "generationRules": [
      "minWords 10",
      "practice mode",
      "rubric 2-3 criteria"
    ],
    "requiredFields": [
      "rubricCriteria"
    ],
    "scoring": "Not auto-graded; points 0 for score, shown as completed.",
    "autoGraded": false,
    "feedback": {
      "correct": "Right. {{explanation}}",
      "wrong": "Sent for review. You will see feedback from your teacher."
    },
    "accessibility": "Voice dictation; private by default.",
    "example": {
      "id": "q1",
      "type": "extended_response",
      "prompt": "What will you do differently in your shop this week?",
      "points": 1,
      "minWords": 10,
      "maxWords": 80,
      "allowDictation": true,
      "rubricCriteria": [
        "Names one action",
        "Says when"
      ]
    }
  },
  {
    "quizTemplateId": "demonstrate_on_video",
    "number": "39",
    "label": "Demonstrate on Video",
    "questionType": "practical_portfolio",
    "useWhen": "Showing a skill being done (short video).",
    "generationRules": [
      "max 60 s video",
      "consent required"
    ],
    "requiredFields": [
      "requiresConsent",
      "rubricCriteria"
    ],
    "scoring": "Educator rubric.",
    "autoGraded": false,
    "feedback": {
      "correct": "Right. {{explanation}}",
      "wrong": "Sent for review. You will see feedback from your teacher."
    },
    "accessibility": "Written steps alternative.",
    "example": {
      "id": "q1",
      "type": "practical_portfolio",
      "prompt": "Record a 60-second video doing your pre-ride check.",
      "points": 4,
      "requiresConsent": true,
      "rubricCriteria": [
        "Checks brakes",
        "Checks lights",
        "Checks tyres"
      ]
    }
  },
  {
    "quizTemplateId": "teach_back",
    "number": "40",
    "label": "Teach It Back",
    "questionType": "spoken_performance",
    "useWhen": "Learner explains the idea aloud as if teaching a friend.",
    "generationRules": [
      "max 60 s",
      "rubric 2-3"
    ],
    "requiredFields": [
      "requiresConsent",
      "rubricCriteria"
    ],
    "scoring": "Educator or self review.",
    "autoGraded": false,
    "feedback": {
      "correct": "Right. {{explanation}}",
      "wrong": "Sent for review. You will see feedback from your teacher."
    },
    "accessibility": "Typed alternative allowed.",
    "example": {
      "id": "q1",
      "type": "spoken_performance",
      "prompt": "Explain to a friend what float is, in under 1 minute.",
      "points": 2,
      "requiresConsent": true,
      "rubricCriteria": [
        "Mentions cash and e-value",
        "Gives an example"
      ]
    }
  },
  {
    "quizTemplateId": "best_deal",
    "number": "41",
    "label": "Best Deal",
    "questionType": "single",
    "useWhen": "Comparing prices or offers to pick the best value.",
    "generationRules": [
      "3-4 offers with UGX and quantities",
      "one clearly best per unit"
    ],
    "requiredFields": [
      "options",
      "correctIndex"
    ],
    "scoring": "All-or-nothing.",
    "autoGraded": true,
    "feedback": {
      "correct": "Right. {{explanation}}",
      "wrong": "Not quite. The answer is {{correctSummary}}. {{explanation}}"
    },
    "accessibility": "Offers as cards with amounts right-aligned.",
    "example": {
      "id": "q1",
      "type": "single",
      "prompt": "Which feed is the best value per kg?",
      "points": 1,
      "options": [
        "70 kg for UGX 98,000",
        "50 kg for UGX 75,000",
        "25 kg for UGX 40,000"
      ],
      "correctIndex": 0,
      "explanation": "1,400 per kg vs 1,500 and 1,600.",
      "images": {
        "stimulus": {
          "kind": "image",
          "source": "sourced",
          "aspectRatio": "1:1",
          "alt": "Bags of poultry feed at an agro shop",
          "searchQuery": "poultry feed bags agro shop Uganda",
          "licenceNote": "Licensed stock photo (Pexels/Unsplash licence) or Peebee-owned photo; keep attribution."
        }
      }
    }
  },
  {
    "quizTemplateId": "change_to_give",
    "number": "42",
    "label": "Change to Give",
    "questionType": "numerical",
    "useWhen": "Working out change for a customer.",
    "generationRules": [
      "note values used in Uganda",
      "unit UGX"
    ],
    "requiredFields": [
      "numericAnswer"
    ],
    "scoring": "Exact.",
    "autoGraded": true,
    "feedback": {
      "correct": "Right. {{explanation}}",
      "wrong": "Not quite. The answer is {{correctSummary}}. {{explanation}}"
    },
    "accessibility": "Keypad and note images optional.",
    "example": {
      "id": "q1",
      "type": "numerical",
      "prompt": "Goods cost UGX 37,500. Customer pays UGX 50,000. Change?",
      "points": 1,
      "numericAnswer": 12500,
      "numericTolerance": 0,
      "unit": "UGX",
      "images": {
        "stimulus": {
          "kind": "image",
          "source": "sourced",
          "aspectRatio": "1:1",
          "alt": "UGX 50,000 note on a counter",
          "searchQuery": "Uganda 50000 shilling note",
          "licenceNote": "Bank of Uganda specimen image or Peebee-owned photo of real UGX money. Never AI generated."
        }
      }
    }
  },
  {
    "quizTemplateId": "rank_by_cost",
    "number": "43",
    "label": "Rank by Cost",
    "questionType": "ordering",
    "useWhen": "Ordering items by cost or size.",
    "generationRules": [
      "include amounts in options",
      "cheapest first unless stated"
    ],
    "requiredFields": [
      "options"
    ],
    "scoring": "Exact order.",
    "autoGraded": true,
    "feedback": {
      "correct": "Right. {{explanation}}",
      "wrong": "Not quite. The answer is {{correctSummary}}. {{explanation}}"
    },
    "accessibility": "Up/down buttons.",
    "example": {
      "id": "q1",
      "type": "ordering",
      "prompt": "Order from cheapest to most expensive.",
      "points": 2,
      "options": [
        "Tape measure — 5,000",
        "Scissors — 25,000",
        "Second-hand machine — 350,000",
        "New machine — 900,000"
      ]
    }
  },
  {
    "quizTemplateId": "spot_all_signs",
    "number": "44",
    "label": "Spot All the Signs",
    "questionType": "multiple",
    "useWhen": "Recognising all warning signs or symptoms.",
    "generationRules": [
      "5-6 options, 2-4 correct"
    ],
    "requiredFields": [
      "options",
      "correctIndexes"
    ],
    "scoring": "Exact set.",
    "autoGraded": true,
    "feedback": {
      "correct": "Right. {{explanation}}",
      "wrong": "Not quite. The answer is {{correctSummary}}. {{explanation}}"
    },
    "accessibility": "Toggle cards; no checkmarks.",
    "example": {
      "id": "q1",
      "type": "multiple",
      "prompt": "Which are signs of a sick chicken? Choose all that apply.",
      "points": 2,
      "options": [
        "Drooping wings",
        "Bright eyes",
        "Watery droppings",
        "Not eating",
        "Loud crowing"
      ],
      "correctIndexes": [
        0,
        2,
        3
      ],
      "images": {
        "stimulus": {
          "kind": "image",
          "source": "sourced",
          "aspectRatio": "1:1",
          "alt": "Sick chicken with drooping wings",
          "searchQuery": "sick chicken drooping wings",
          "licenceNote": "Licensed stock photo (Pexels/Unsplash licence) or Peebee-owned photo; keep attribution."
        }
      }
    }
  },
  {
    "quizTemplateId": "diagnostic_probe",
    "number": "45",
    "label": "Diagnostic Probe",
    "questionType": "single",
    "useWhen": "Pre-test question where each wrong option reveals a specific misconception.",
    "generationRules": [
      "mode diagnostic",
      "each distractor maps to one misconception (in explanation)"
    ],
    "requiredFields": [
      "options",
      "correctIndex"
    ],
    "scoring": "Not graded for pass; used to route lessons.",
    "autoGraded": true,
    "feedback": {
      "correct": "Right. {{explanation}}",
      "wrong": "Not quite. The answer is {{correctSummary}}. {{explanation}}"
    },
    "accessibility": "Same as single choice; no timer.",
    "example": {
      "id": "q1",
      "type": "single",
      "prompt": "Profit is…",
      "points": 1,
      "options": [
        "All the money you receive",
        "Money left after costs",
        "Money in your phone"
      ],
      "correctIndex": 1,
      "explanation": "A → confuses sales with profit; C → confuses float with profit."
    }
  }
];

export function getQuizTemplate(id: string): QuizTemplateDefinition | undefined {
  return QUIZ_TEMPLATES.find((t) => t.quizTemplateId === id);
}
