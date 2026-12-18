import { COURSE_DEPTH_SCALING, type CourseDepth, type LessonPoll, type LessonSlide } from "@peebee/shared";

export type GeneratedQuestionPayload = {
  topicTag: string;
  prompt: string;
  options: string[];
  correctIndex: number;
  explanation: string;
};

export type GeneratedLessonPayload = {
  title: string;
  lessonType: "slides" | "audio" | "poll" | "video" | "notes";
  estimatedMinutes: number;
  slides: LessonSlide[];
  studyNotes: string;
  poll: LessonPoll;
  audioScript: string;
  visualPrompt: string;
  videoPrompt?: string;
  questions: GeneratedQuestionPayload[];
};

export type GeneratedModulePayload = {
  title: string;
  summary: string;
  lessons: GeneratedLessonPayload[];
};

export type GeneratedCoursePayload = {
  title: string;
  description: string;
  category: string;
  difficulty: string;
  safetyDisclaimer: string;
  modules: GeneratedModulePayload[];
  finalExam: GeneratedQuestionPayload[];
};

const SENSITIVE_HEALTH_RE =
  /\b(malaria|fever|disease|infection|clinic|medical|medicine|treatment|symptom|first aid|diabetes|hiv|pregnancy|maternal|health|dose|drug|antibiotic|bleeding|burn|poison)\b/i;
const SENSITIVE_LEGAL_FINANCE_RE =
  /\b(legal|law|court|tax|ura|compliance|invest|audit|loan|contract|insurance)\b/i;

export function inferSafetyDisclaimer(topic: string, existing?: string): string {
  if (existing && existing.trim().length > 10) return existing.trim();
  if (SENSITIVE_HEALTH_RE.test(topic)) {
    return "Health & safety notice: This course provides educational guidance only and is not a substitute for clinical diagnosis or treatment. Always confirm symptoms, dosages, and urgent care decisions with a qualified medical professional or licensed health facility.";
  }
  if (SENSITIVE_LEGAL_FINANCE_RE.test(topic)) {
    return "Guidance notice: Educational overview only. Verify official tax, legal, or regulatory decisions with a qualified professional or statutory authority.";
  }
  return "";
}

export function toSpokenNarration(raw: string): string {
  return raw
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/[`*_#>~]/g, "")
    .replace(/^\s*[-+•]\s+/gm, "")
    .replace(/\n{2,}/g, ". ")
    .replace(/\n/g, ". ")
    .replace(/\s{2,}/g, " ")
    .replace(/\.\s*\./g, ".")
    .trim();
}

export function depthModuleCount(depth: CourseDepth, maxModules = 8): number {
  const target = depth === "short" ? 3 : depth === "deep" ? 8 : 5;
  return Math.max(1, Math.min(maxModules, target));
}

function xmlEscape(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function wrapLines(text: string, maxChars: number, maxLines: number): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let line = "";
  for (const w of words) {
    if ((line + " " + w).trim().length <= maxChars) {
      line = (line + " " + w).trim();
    } else {
      if (line) lines.push(line);
      line = w;
      if (lines.length >= maxLines - 1) break;
    }
  }
  if (line && lines.length < maxLines) lines.push(line);
  return lines.length ? lines : ["Peebee Learn Visual"];
}

export function buildSvgDiagram(prompt: string, label = "Concept Diagram"): Uint8Array {
  const cleaned = prompt.replace(/^Educational illustration for:\s*/i, "").trim();
  const titleLines = wrapLines(cleaned || label, 38, 3);
  const subtitle = xmlEscape(label.slice(0, 48));

  const titleSvg = titleLines
    .map(
      (ln, idx) =>
        `<text x="64" y="${178 + idx * 42}" fill="#0A0A0A" font-family="system-ui, -apple-system, sans-serif" font-size="30" font-weight="800">${xmlEscape(ln)}</text>`,
    )
    .join("");

  const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 960 540" width="960" height="540">
  <rect width="960" height="540" rx="28" fill="#F7F3EE"/>
  <rect x="24" y="24" width="912" height="492" rx="22" fill="#FFFFFF" stroke="#0A0A0A" stroke-opacity="0.08" stroke-width="2"/>
  <circle cx="804" cy="146" r="108" fill="#C9A227" fill-opacity="0.18"/>
  <circle cx="836" cy="364" r="134" fill="#1B7A4E" fill-opacity="0.14"/>
  <rect x="64" y="64" width="210" height="36" rx="18" fill="#C9A227"/>
  <text x="169" y="88" text-anchor="middle" fill="#0A0A0A" font-family="system-ui, -apple-system, sans-serif" font-size="15" font-weight="700">PEEBEE LEARN</text>
  <text x="64" y="128" fill="#1B7A4E" font-family="system-ui, -apple-system, sans-serif" font-size="16" font-weight="700">${subtitle}</text>
  ${titleSvg}
  <g transform="translate(64, 340)">
    <rect x="0" y="0" width="248" height="118" rx="18" fill="#F7F3EE" stroke="#C9A227" stroke-width="2"/>
    <circle cx="34" cy="36" r="14" fill="#C9A227"/>
    <text x="34" y="41" text-anchor="middle" fill="#0A0A0A" font-family="system-ui, sans-serif" font-size="14" font-weight="800">1</text>
    <text x="60" y="41" fill="#0A0A0A" font-family="system-ui, sans-serif" font-size="18" font-weight="700">Understand</text>
    <text x="20" y="76" fill="#5C6670" font-family="system-ui, sans-serif" font-size="14">Identify core signs &amp; context</text>

    <rect x="276" y="0" width="248" height="118" rx="18" fill="#F7F3EE" stroke="#1B7A4E" stroke-width="2"/>
    <circle cx="310" cy="36" r="14" fill="#1B7A4E"/>
    <text x="310" y="41" text-anchor="middle" fill="#FFFFFF" font-family="system-ui, sans-serif" font-size="14" font-weight="800">2</text>
    <text x="336" y="41" fill="#0A0A0A" font-family="system-ui, sans-serif" font-size="18" font-weight="700">Apply</text>
    <text x="296" y="76" fill="#5C6670" font-family="system-ui, sans-serif" font-size="14">Take safe everyday action</text>

    <rect x="552" y="0" width="248" height="118" rx="18" fill="#0A0A0A"/>
    <circle cx="586" cy="36" r="14" fill="#C9A227"/>
    <text x="586" y="41" text-anchor="middle" fill="#0A0A0A" font-family="system-ui, sans-serif" font-size="14" font-weight="800">3</text>
    <text x="612" y="41" fill="#FFFFFF" font-family="system-ui, sans-serif" font-size="18" font-weight="700">Verify</text>
    <text x="572" y="76" fill="#F7F3EE" fill-opacity="0.85" font-family="system-ui, sans-serif" font-size="14">Check mastery &amp; get certified</text>
  </g>
</svg>`;
  return new TextEncoder().encode(svg);
}

function makeSlide(heading: string, bullets: string[], takeaway: string, visualPrompt: string): LessonSlide {
  return {
    id: crypto.randomUUID().replace(/-/g, "").slice(0, 12),
    heading,
    bullets,
    takeaway,
    visualPrompt,
  };
}

function buildMalariaCourse(depth: CourseDepth, maxModules: number, language: string): GeneratedCoursePayload {
  const modules: GeneratedModulePayload[] = [
    {
      title: "Causes & Transmission",
      summary: "Understand Plasmodium parasites, female Anopheles mosquitoes, and the bite-to-fever cycle.",
      lessons: [
        {
          title: "How Malaria Spreads in the Community",
          lessonType: "slides",
          estimatedMinutes: 6,
          slides: [
            makeSlide(
              "The Parasite and the Vector",
              [
                "Malaria is caused by Plasmodium parasites, most severely Plasmodium falciparum.",
                "Only infected female Anopheles mosquitoes transmit the parasite through night-time bites.",
                "Stagnant puddles, uncovered containers, and tall bush near homes breed mosquitoes.",
              ],
              "Breaking the mosquito breeding and biting cycle stops malaria before illness begins.",
              "Diagram of female Anopheles mosquito life cycle around stagnant water",
            ),
            makeSlide(
              "Inside the Human Body",
              [
                "Parasites travel from the bite site to the liver within minutes.",
                "After multiplying in the liver, they enter red blood cells and cause recurring fever.",
                "Prompt testing stops severe red-blood-cell destruction and anaemia.",
              ],
              "Early detection protects red blood cells and prevents organ complications.",
              "Simple visual of malaria parasite lifecycle from mosquito bite to liver to blood cells",
            ),
          ],
          studyNotes:
            "Key Facts:\n1. Cause: Plasmodium parasite (NOT bad weather or dirty drinking water).\n2. Vector: Female Anopheles mosquito, biting mainly between dusk and dawn.\n3. Breeding sites: Standing rainwater in tyres, ditches, hoof prints, and uncovered drums.",
          poll: {
            question: "Which mosquito control challenge is most common around your home or workplace?",
            options: ["Standing water puddles", "Torn or missing bed nets", "Open doors at dusk", "Tall grass around drains"],
            reflectionPrompt: "Name one standing-water spot you can clear or cover this week.",
          },
          audioScript: toSpokenNarration(
            `Welcome to Module 1 on Causes and Transmission. Malaria is caused by a tiny parasite called Plasmodium, which is carried by the female Anopheles mosquito. These mosquitoes usually bite between dusk and dawn and breed in still rainwater around homes. Once a person is bitten, the parasites move to the liver and later enter red blood cells, causing fever and chills. Understanding how malaria spreads helps you protect your entire household.`,
          ),
          visualPrompt: "Female Anopheles mosquito transmission cycle around home environment",
          videoPrompt: "Short animated close-up explainer showing Anopheles mosquito life cycle from stagnant water to human bite",
          questions: [
            {
              topicTag: "Transmission",
              prompt: "What organism directly transmits malaria from person to person?",
              options: [
                "Houseflies on uncovered food",
                "Female Anopheles mosquitoes carrying Plasmodium parasites",
                "Contaminated borehole water",
                "Cold evening air",
              ],
              correctIndex: 1,
              explanation: "Female Anopheles mosquitoes inject Plasmodium parasites during blood meals, mostly at night.",
            },
            {
              topicTag: "Transmission",
              prompt: "Where do malaria-carrying mosquitoes primarily lay their eggs?",
              options: [
                "Dry sandy soil",
                "Fast-flowing rivers",
                "Clean or stagnant shallow water collections near homes",
                "Inside sealed metallic water tanks",
              ],
              correctIndex: 2,
              explanation: "Stagnant shallow water such as puddles, open containers, and ditches gives larvae safe conditions to hatch.",
            },
            {
              topicTag: "Parasite Cycle",
              prompt: "Which human cells do malaria parasites invade after leaving the liver?",
              options: ["Skin cells", "Red blood cells", "Muscle fibres", "Nerve endings"],
              correctIndex: 1,
              explanation: "Multiplying inside red blood cells causes cell rupture, fever episodes, and anaemia.",
            },
          ],
        },
      ],
    },
    {
      title: "Prevention & Household Protection",
      summary: "Daily habits that keep mosquitoes out and protect children and pregnant mothers.",
      lessons: [
        {
          title: "LLIN Bed Nets & Vector Control",
          lessonType: "slides",
          estimatedMinutes: 7,
          slides: [
            makeSlide(
              "Sleeping Under Treated Nets Every Night",
              [
                "Long-Lasting Insecticidal Nets (LLINs) kill mosquitoes that land on the mesh.",
                "Tuck net edges firmly under the mattress before sleeping and repair tears quickly.",
                "Hang new nets in the shade for 24 hours before first use and wash gently with mild soap.",
              ],
              "Consistent nightly LLIN use cuts severe malaria risk dramatically for children under five.",
              "Properly tucked Long-Lasting Insecticidal Net over a family bed",
            ),
            makeSlide(
              "Environmental & Home Barriers",
              [
                "Drain stagnant water weekly and fill potholes around the compound.",
                "Close windows before 6:00 PM or install intact wire mesh screens.",
                "Support Indoor Residual Spraying (IRS) and antenatal IPTp doses for pregnant women.",
              ],
              "Combining treated nets with source drainage provides layered household defence.",
              "Home prevention checklist: drained puddles, window screens, and tucked bed net",
            ),
          ],
          studyNotes:
            "Prevention Checklist:\n- Sleep under an intact LLIN every single night.\n- Drain or cover all standing water once every 7 days.\n- Pregnant women should attend ANC early for Intermittent Preventive Treatment (IPTp-SP).",
          poll: {
            question: "How often should stagnant water around a compound be drained or cleared?",
            options: ["Once a year", "Every 7 days", "Only during dry season", "Never"],
            reflectionPrompt: "Share how you remind family members to tuck in their bed nets at dusk.",
          },
          audioScript: toSpokenNarration(
            `In this lesson on Prevention and Household Protection, we focus on practical daily habits. Sleeping under an intact long lasting insecticidal net every night is the single strongest shield against night bites. Tuck the edges tightly under the mattress and wash the net gently in cool water only when dirty, drying it in the shade. Around the home, clear puddles and open tins every week so mosquito larvae cannot mature, and close windows before dusk.`,
          ),
          visualPrompt: "Household malaria prevention with tucked treated bed net and drained puddles",
          questions: [
            {
              topicTag: "Prevention",
              prompt: "How should a Long-Lasting Insecticidal Net (LLIN) be dried after washing?",
              options: [
                "In direct scorching midday sunlight",
                "Over a charcoal stove",
                "In the shade away from direct sunlight",
                "Ironed dry on high heat",
              ],
              correctIndex: 2,
              explanation: "Direct sunlight degrades the insecticide coating on the net; drying in the shade preserves effectiveness.",
            },
            {
              topicTag: "Prevention",
              prompt: "Why should children under five and pregnant women be prioritized for treated bed nets?",
              options: [
                "They attract fewer mosquitoes",
                "They face the highest risk of severe malaria and anaemia",
                "They cannot take oral fluids",
                "Nets only work for light sleepers",
              ],
              correctIndex: 1,
              explanation: "Young children and pregnant women have higher vulnerability to severe complications and placental malaria.",
            },
            {
              topicTag: "Vector Control",
              prompt: "Which timing is best for closing unscreened bedroom windows to block Anopheles mosquitoes?",
              options: ["Midnight", "Just before dusk (around 6 PM)", "Midday", "After 10 PM"],
              correctIndex: 1,
              explanation: "Closing unscreened windows before dusk prevents mosquitoes from entering when peak biting starts.",
            },
          ],
        },
      ],
    },
    {
      title: "Symptoms & Danger Signs",
      summary: "Spot early malaria symptoms quickly and recognize emergency red flags.",
      lessons: [
        {
          title: "Recognizing Early Illness vs Severe Malaria",
          lessonType: "audio",
          estimatedMinutes: 6,
          slides: [
            makeSlide(
              "Common Early Symptoms",
              [
                "Fever, chills, sweating, headache, and body aches typically appear 7 to 14 days after a bite.",
                "Children may show poor appetite, irritability, vomiting, or unusual tiredness.",
                "Early symptoms look like many other fevers—always confirm with a test.",
              ],
              "Never guess based on fever alone; test within 24 hours of symptom onset.",
              "Early malaria symptom guide showing fever thermometer and fatigue indicators",
            ),
            makeSlide(
              "Emergency Danger Signs (Seek Hospital Immediately)",
              [
                "Convulsions, repeated vomiting, inability to drink or breastfeed, or extreme drowsiness.",
                "Rapid difficult breathing, dark urine, or pale palms indicating severe anaemia.",
                "Any danger sign requires urgent referral to a health facility for injectable care.",
              ],
              "Danger signs mean severe malaria—go to the nearest clinic or hospital immediately.",
              "Red flag danger signs poster for severe malaria referral",
            ),
          ],
          studyNotes:
            "Symptom Watch:\n- Uncomplicated: Fever, headache, joint pain, chills, mild nausea.\n- Danger Signs (Emergency): Convulsions, coma/confusion, unable to hold down fluids, pale palms/conjunctiva, dark tea-coloured urine, fast breathing.",
          poll: {
            question: "What should a caregiver do first when a child develops fever and convulsions?",
            options: [
              "Wait two days to see if fever drops",
              "Take the child immediately to an emergency health facility",
              "Give leftover herbs only",
              "Skip testing and give adult painkillers",
            ],
            reflectionPrompt: "Do you know the fastest route and contact number for your nearest clinic?",
          },
          audioScript: toSpokenNarration(
            `Recognizing malaria early saves lives. Typical early signs include fever, chills, headache, muscle aches, and loss of appetite, appearing one to two weeks after an infected mosquito bite. Because typhoid and viral infections also cause fever, always get a diagnostic test within twenty four hours. If a child or adult shows danger signs such as convulsions, repeated vomiting, extreme weakness, pale palms, or confusion, treat it as an emergency and go straight to a clinic or hospital.`,
          ),
          visualPrompt: "Warning card contrasting early fever symptoms with urgent hospital danger signs",
          questions: [
            {
              topicTag: "Danger Signs",
              prompt: "Which symptom is an urgent danger sign requiring immediate hospital referral?",
              options: [
                "Mild thirst after walking",
                "Convulsions or inability to drink fluids",
                "Slight muscle stiffness after work",
                "Normal appetite with mild fatigue",
              ],
              correctIndex: 1,
              explanation: "Convulsions and inability to drink indicate possible cerebral or severe malaria needing immediate medical care.",
            },
            {
              topicTag: "Symptoms",
              prompt: "How soon after an infectious bite do malaria symptoms usually appear?",
              options: ["Within 10 minutes", "7 to 14 days on average", "After 6 months", "Only in winter"],
              correctIndex: 1,
              explanation: "Most Plasmodium falciparum infections show symptoms 7 to 14 days after the bite.",
            },
            {
              topicTag: "Anaemia",
              prompt: "Pale inner eyelids and pale palms in a feverish child often signal what complication?",
              options: ["Mild dehydration only", "Severe anaemia", "Ear infection", "Normal recovery"],
              correctIndex: 1,
              explanation: "Malaria destroys red blood cells, leading to dangerous anaemia that requires prompt evaluation.",
            },
          ],
        },
      ],
    },
    {
      title: "Testing, Diagnosis & Treatment",
      summary: "The Test, Treat, Track rule: RDTs, microscopy, and completing prescribed ACT doses.",
      lessons: [
        {
          title: "Confirm First, Complete Full ACT Course",
          lessonType: "slides",
          estimatedMinutes: 7,
          slides: [
            makeSlide(
              "Test Before You Treat",
              [
                "Rapid Diagnostic Tests (RDTs) give accurate results in 15 minutes from a finger prick.",
                "Microscopy confirms parasite density and species at health centres.",
                "Testing prevents wasted money and stops antimalarial drug resistance.",
              ],
              "Test first—never buy antimalarials blindly for every fever.",
              "Healthcare worker performing a Malaria Rapid Diagnostic Test (RDT)",
            ),
            makeSlide(
              "Safe, Complete Treatment",
              [
                "Artemisinin-based Combination Therapy (ACT, e.g. Coartem) is standard for uncomplicated malaria.",
                "Always finish the full 3-day prescribed course even if fever disappears on day two.",
                "Avoid fake or unprescribed monotherapy tablets and confirm dosages with a clinician.",
              ],
              "Finishing every prescribed dose clears remaining parasites and prevents relapse.",
              "Three-day ACT medicine blister pack adherence reminder graphic",
            ),
          ],
          studyNotes:
            "Test, Treat, Track:\n1. Test via RDT or blood slide microscopy before taking antimalarials.\n2. Take weight/age-appropriate ACT prescribed by a qualified health worker.\n3. Complete all 3 days of tablets; return to clinic if fever persists after 48 hours.",
          poll: {
            question: "If fever goes away on Day 2 of a 3-day ACT prescription, what should the patient do?",
            options: [
              "Save remaining tablets for next month",
              "Finish the full prescribed 3-day course",
              "Double the final dose",
              "Stop medicine immediately",
            ],
            reflectionPrompt: "Why does stopping medication early encourage drug resistance?",
          },
          audioScript: toSpokenNarration(
            `Module 4 covers Testing, Diagnosis, and Safe Treatment. Global and Ugandan health guidelines recommend the Test, Treat, and Track rule. Before taking malaria tablets, get a fifteen minute rapid diagnostic test or blood slide check at a clinic. If positive for uncomplicated malaria, a clinician prescribes a three day course of Artemisinin based Combination Therapy. Always finish all tablets on schedule even if you feel better on day two, so remaining parasites are completely cleared.`,
          ),
          visualPrompt: "Test Treat Track clinical flow: finger prick RDT test to 3-day ACT adherence",
          questions: [
            {
              topicTag: "Diagnosis",
              prompt: "Why should a fever be tested with an RDT or microscopy before taking antimalarials?",
              options: [
                "Because many other illnesses cause fever and wrong drugs delay real care",
                "Because RDTs replace all treatment",
                "To increase tablet side effects",
                "Only children need testing",
              ],
              correctIndex: 0,
              explanation: "Confirming malaria ensures the right illness is treated and preserves antimalarial effectiveness.",
            },
            {
              topicTag: "Treatment",
              prompt: "What happens if a patient stops taking ACT tablets early once they feel better?",
              options: [
                "Remaining parasites can rebound and develop drug resistance",
                "Immunity becomes permanent",
                "Mosquitoes cannot bite again",
                "Fever can never return",
              ],
              correctIndex: 0,
              explanation: "Surviving parasites multiply again and may adapt to resist the medicine.",
            },
            {
              topicTag: "Treatment",
              prompt: "If symptoms worsen or fever remains 48 hours into treatment, what is the safest step?",
              options: [
                "Return promptly to a qualified health facility for re-evaluation",
                "Mix three random antibiotics at home",
                "Wait another two weeks",
                "Ignore vomiting",
              ],
              correctIndex: 0,
              explanation: "Persistent or worsening fever requires clinical review for severe disease or another cause of fever.",
            },
          ],
        },
      ],
    },
    {
      title: "Community Follow-Up & Recovery",
      summary: "Supporting recovery, nutrition, hydration, and neighbourhood malaria elimination.",
      lessons: [
        {
          title: "Recovery Care & Village Action",
          lessonType: "notes",
          estimatedMinutes: 5,
          slides: [
            makeSlide(
              "Hydration & Nutrition During Recovery",
              [
                "Give clean fluids frequently (ORS, porridge, clean water) especially when fever sweats occur.",
                "Offer small, energy-rich meals and iron/folate foods if anaemia was present.",
                "Keep the recovering person under a bed net so mosquitoes do not carry parasites onward.",
              ],
              "Protecting a recovering patient under a net shields the whole family from secondary spread.",
              "Recovery care summary: clean hydration, nutritious food, and bed net protection",
            ),
          ],
          studyNotes:
            "Community Action Plan:\n- Connect with Village Health Teams (VHTs) for fever screening.\n- Encourage neighbours to clear shared drainage channels after rain.\n- Check bed nets monthly and stitch small tears immediately.",
          poll: {
            question: "Which community action helps reduce malaria fastest across a whole village?",
            options: [
              "Collective drainage clearing and universal LLIN sleep coverage",
              "Keeping windows open all evening",
              "Sharing half-finished medicine packs",
              "Waiting until harvest season",
            ],
            reflectionPrompt: "Write one action you will share with a family member or neighbour today.",
          },
          audioScript: toSpokenNarration(
            `In our final module, we look at Recovery and Community Action. Someone recovering from malaria needs plenty of clean fluids, regular light meals, and continued rest under a treated bed net so mosquitoes cannot pick up remaining parasites. Across your neighbourhood, partnering with Village Health Teams and keeping drainage channels clear after heavy rains protects everyone, especially infants and expectant mothers.`,
          ),
          visualPrompt: "Community health team coordinating drainage clearing and net distribution",
          questions: [
            {
              topicTag: "Recovery",
              prompt: "Why should a person recovering from malaria still sleep under an LLIN bed net?",
              options: [
                "To prevent mosquitoes from picking up parasites and infecting family members",
                "Because nets lower room temperature",
                "Only to block sunlight",
                "To avoid drinking water",
              ],
              correctIndex: 0,
              explanation: "Mosquitoes biting an infected person become carriers; a bed net breaks onward transmission.",
            },
            {
              topicTag: "Community Action",
              prompt: "Who commonly supports early fever screening and health referrals at village level in Uganda?",
              options: ["Village Health Teams (VHTs)", "Bus conductors", "Hardware cashiers", "Radio DJs only"],
              correctIndex: 0,
              explanation: "Village Health Teams (VHTs) provide vital community triage, education, and referrals.",
            },
            {
              topicTag: "Recovery",
              prompt: "Which supportive measure helps a child with malaria fever recover strength safely?",
              options: [
                "Frequent clean fluids and small nourishing meals",
                "Withholding water until fever ends",
                "Heavy physical chores",
                "Skipping clinical follow-up",
              ],
              correctIndex: 0,
              explanation: "Fever increases fluid loss; regular hydration and nutrition support safe recovery alongside prescribed medicine.",
            },
          ],
        },
      ],
    },
  ];

  // Add extra deeper modules if depth === "deep" (up to 8)
  const deepExtras: GeneratedModulePayload[] = [
    {
      title: "Malaria in Pregnancy (IPTp & ANC)",
      summary: "Protecting expectant mothers and newborns from placental malaria.",
      lessons: [
        {
          title: "Antenatal Prevention & Safe Medicines",
          lessonType: "slides",
          estimatedMinutes: 6,
          slides: [
            makeSlide(
              "Why Pregnancy Increases Risk",
              [
                "Pregnancy lowers natural malaria immunity and parasites can hide in the placenta.",
                "Untreated malaria increases risks of maternal anaemia and low birth weight.",
                "IPTp-SP doses at antenatal visits protect mother and baby alongside daily LLIN use.",
              ],
              "Early antenatal care protects both mother and unborn child.",
              "Antenatal clinic shield protecting expectant mother and baby",
            ),
          ],
          studyNotes: "Always consult an antenatal clinician before taking any fever medicine during pregnancy.",
          poll: {
            question: "When should an expectant mother start antenatal clinics for malaria protection?",
            options: ["As soon as pregnancy is confirmed", "Only in month nine", "After delivery", "Never"],
          },
          audioScript: toSpokenNarration(
            "Pregnancy changes immune responses, making malaria especially dangerous for both mother and baby. Early antenatal visits provide safe intermittent preventive doses and treated nets.",
          ),
          visualPrompt: "Antenatal malaria protection diagram",
          questions: [
            {
              topicTag: "Pregnancy",
              prompt: "Why are early antenatal visits vital for malaria prevention?",
              options: [
                "Expectant mothers receive supervised preventive doses (IPTp) and treated nets",
                "Antenatal clinics attract mosquitoes",
                "Pregnant women never get malaria",
                "It replaces all nutrition",
              ],
              correctIndex: 0,
              explanation: "Clinician-guided IPTp and nightly LLIN use significantly cut placental malaria and low birth weight.",
            },
            {
              topicTag: "Pregnancy",
              prompt: "What complication can placental malaria cause if left untreated?",
              options: ["Low birth weight and maternal anaemia", "Stronger eyesight", "Faster running", "No effect"],
              correctIndex: 0,
              explanation: "Placental infection disrupts nutrient flow and destroys maternal red blood cells.",
            },
            {
              topicTag: "Pregnancy",
              prompt: "Should pregnant women take unprescribed over-the-counter antimalarials without checking?",
              options: [
                "No—some drugs are unsafe in early pregnancy and require clinical prescription",
                "Yes, any tablet works",
                "Only double doses",
                "Testing is unnecessary",
              ],
              correctIndex: 0,
              explanation: "Trimester-specific drug safety must be verified by a qualified clinician.",
            },
          ],
        },
      ],
    },
    {
      title: "Seasonal Spikes & Travel Preparedness",
      summary: "Managing rainy-season surges and prophylactic guidance for non-immune travellers.",
      lessons: [
        {
          title: "Rainy Season Readiness",
          lessonType: "slides",
          estimatedMinutes: 5,
          slides: [
            makeSlide(
              "Preparing Before the Rains",
              [
                "Vector numbers surge 2–4 weeks after heavy rains fill open ground depressions.",
                "Inspect gutters, flower pots, and construction trenches before rainy peaks.",
                "Non-immune travellers entering endemic zones should consult a travel clinic on prophylaxis.",
              ],
              "Pre-rain cleanups flatten seasonal malaria spikes before they reach clinics.",
              "Seasonal readiness calendar showing rainy season drainage action",
            ),
          ],
          studyNotes: "Rainy seasons create temporary puddles; weekly checks keep mosquito populations low.",
          poll: {
            question: "When do mosquito populations peak after heavy rainfall?",
            options: ["2 to 4 weeks later", "10 minutes later", "1 year later", "Never"],
          },
          audioScript: toSpokenNarration(
            "Mosquito surges typically peak two to four weeks after heavy rains. Clearing clogged roof gutters and puddles early prevents seasonal spikes.",
          ),
          visualPrompt: "Rainy season vector control timeline",
          questions: [
            {
              topicTag: "Seasonal Readiness",
              prompt: "Why do malaria cases often rise a few weeks after heavy rain?",
              options: [
                "Rainwater pools allow Anopheles larvae to mature into biting adults",
                "Rain directly carries parasites",
                "Clouds create parasites",
                "Nets stop working in rain",
              ],
              correctIndex: 0,
              explanation: "Warm standing rainwater accelerates the egg-to-adult mosquito cycle.",
            },
            {
              topicTag: "Travel Safety",
              prompt: "What should a non-immune visitor do before travelling to a high-transmission malaria region?",
              options: [
                "Consult a qualified doctor about preventive prophylaxis and carry bed protection",
                "Skip all precautions",
                "Take leftover antibiotics",
                "Avoid drinking water",
              ],
              correctIndex: 0,
              explanation: "Medical travel advice ensures appropriate preventive medicine and bite protection.",
            },
            {
              topicTag: "Seasonal Readiness",
              prompt: "Which outdoor household item frequently collects unnoticed breeding water during rains?",
              options: ["Discarded tyres and uncovered buckets", "Indoor bookshelves", "Sealed metal pipes", "Dry firewood"],
              correctIndex: 0,
              explanation: "Old tyres, tins, and buckets hold small pools ideal for mosquito larvae.",
            },
          ],
        },
      ],
    },
    {
      title: "Myths vs Evidence & Household Action Plan",
      summary: "Debunking common myths and building a practical family protection routine.",
      lessons: [
        {
          title: "Separating Facts from Myths",
          lessonType: "notes",
          estimatedMinutes: 5,
          slides: [
            makeSlide(
              "Common Myths Debunked",
              [
                "Myth: Getting rained on or eating mangoes causes malaria. Fact: Only infected mosquitoes transmit it.",
                "Myth: Bed nets cause suffocation. Fact: Modern LLIN mesh allows full airflow while blocking mosquitoes.",
                "Fact: Early RDT testing and full ACT treatment save lives and household income.",
              ],
              "Evidence-based habits keep families healthy and avoid costly hospital stays.",
              "Myths vs Facts comparison graphic for malaria education",
            ),
          ],
          studyNotes: "Share accurate facts politely in community groups and reinforce nightly bed-net habits.",
          poll: {
            question: "Which myth is most important to correct in your circle?",
            options: [
              "Mangoes or rain cause malaria",
              "Testing is a waste of time",
              "Stopping medicine early is fine",
              "Bed nets block too much air",
            ],
          },
          audioScript: toSpokenNarration(
            "In our closing module, we separate myths from evidence. Getting wet in the rain or eating seasonal fruit never causes malaria; only an infected female Anopheles bite transmits the parasite. Modern nets breathe easily and protect your family all night.",
          ),
          visualPrompt: "Fact vs Myth educational summary card",
          questions: [
            {
              topicTag: "Evidence & Myths",
              prompt: "Which statement is scientifically accurate about malaria?",
              options: [
                "Eating mangoes causes malaria",
                "Only Plasmodium parasites transmitted by female Anopheles mosquitoes cause malaria",
                "Cold drinks trigger malaria",
                "Malaria spreads by shaking hands",
              ],
              correctIndex: 1,
              explanation: "Malaria is strictly a vector-borne parasitic infection, never caused by fruit, rain, or casual contact.",
            },
            {
              topicTag: "Evidence & Myths",
              prompt: "Why are modern LLIN bed nets safe for nightly sleep in warm rooms?",
              options: [
                "Their wide-weave mesh permits steady airflow while blocking mosquitoes",
                "They seal out all oxygen",
                "They produce heat",
                "They require electricity",
              ],
              correctIndex: 0,
              explanation: "Approved LLIN mesh allows ventilation while presenting a physical and insecticidal barrier.",
            },
            {
              topicTag: "Action Plan",
              prompt: "Which combination forms the strongest household malaria defence?",
              options: [
                "Nightly LLIN use, weekly drainage, prompt RDT testing, and full ACT adherence",
                "Guessing symptoms without testing",
                "Leaving doors open at dusk",
                "Sharing partial medicine doses",
              ],
              correctIndex: 0,
              explanation: "Layered prevention plus rapid accurate diagnosis and complete treatment protects households best.",
            },
          ],
        },
      ],
    },
  ];

  const targetCount = depthModuleCount(depth, maxModules);
  const selectedModules = [...modules, ...deepExtras].slice(0, targetCount);
  const finalExam = selectedModules.flatMap((m) => m.lessons.flatMap((l) => l.questions)).slice(0, 14);

  return {
    title: "Malaria: Causes, Prevention, Symptoms & Safe Treatment",
    description:
      "A practical, community-ready guide to understanding how malaria spreads, protecting your household every night, spotting danger signs early, and following Test-Treat-Track care.",
    category: "Health & Safety",
    difficulty: "Beginner",
    safetyDisclaimer: inferSafetyDisclaimer("malaria treatment"),
    modules: selectedModules,
    finalExam,
  };
}

export function buildFallbackCourse(input: {
  topic: string;
  audience?: string;
  language?: string;
  depth?: CourseDepth;
  maxModules?: number;
}): GeneratedCoursePayload {
  const topic = input.topic.trim() || "Practical Everyday Skills";
  const depth = input.depth ?? "standard";
  const language = input.language?.trim() || "English";
  const maxModules = input.maxModules ?? 8;

  if (/\bmalaria\b/i.test(topic)) {
    return buildMalariaCourse(depth, maxModules, language);
  }

  const isBookkeeping = /\b(bookkeeping|financial records|accounting|shop|ledger|cashbook)\b/i.test(topic);
  const isFirstAid = /\b(first aid|emergency|cpr|bleeding|burn)\b/i.test(topic);

  const category = isBookkeeping
    ? "Business & Finance"
    : isFirstAid
      ? "Health & Safety"
      : /\b(code|python|web|software|ai|digital|computer|mobile money)\b/i.test(topic)
        ? "Digital & Tech"
        : "Practical Skills";

  const moduleBlueprints = isBookkeeping
    ? [
        {
          title: "Separating Business & Personal Money",
          summary: "Why keeping shop cash distinct from household spending is the foundation of profit clarity.",
          focus: "cash separation, owner drawings, and opening float tracking",
        },
        {
          title: "Recording Daily Sales & Expenses",
          summary: "How to capture every cash and Mobile Money sale in a simple two-column daily log.",
          focus: "daily cashbook entries, receipts, and MoMo merchant logs",
        },
        {
          title: "Tracking Stock, Credit & Suppliers",
          summary: "Prevent silent losses from expired stock, unrecorded customer credit, and supplier debts.",
          focus: "stock count cards, customer credit ledger, and reorder points",
        },
        {
          title: "Weekly Profit & Loss Checkup",
          summary: "Calculate gross margin, subtract operating costs, and find true net profit in 15 minutes.",
          focus: "gross profit formula, rent/utilities allocation, and weekly cash reconciliation",
        },
        {
          title: "Reinvesting & Tax Readiness",
          summary: "Build emergency savings, price goods accurately, and organize clean monthly summaries.",
          focus: "cash reserve targets, pricing margin rules, and tidy monthly folders",
        },
        {
          title: "Digital Tools & Mobile Money Reconciliation",
          summary: "Match MoMo statements against register totals so nothing slips through.",
          focus: "transaction fee logging, merchant IDs, and daily closing totals",
        },
        {
          title: "Handling Seasonal Slowdowns",
          summary: "Plan working capital ahead of school fees and supplier price shifts.",
          focus: "cashflow forecasting, supplier terms, and slow-moving stock clearance",
        },
        {
          title: "Growing Safely Without Cash Crunches",
          summary: "Decide when to expand stock or hire help using real ledger numbers.",
          focus: "break-even checks, staff payroll logs, and monthly review rituals",
        },
      ]
    : [
        {
          title: `Foundations of ${topic}`,
          summary: `Core concepts, terminology, and why ${topic} matters in everyday life.`,
          focus: `core building blocks and key terms for ${topic}`,
        },
        {
          title: `Essential Tools & Setup for ${topic}`,
          summary: `How to prepare your environment, tools, and habits before taking action.`,
          focus: `practical preparation, safety checks, and common beginner mistakes`,
        },
        {
          title: `Step-by-Step Practice in ${topic}`,
          summary: `Guided walkthrough of the primary workflow from start to finish.`,
          focus: `real-world application steps and decision checkpoints`,
        },
        {
          title: `Spotting Problems & Troubleshooting`,
          summary: `How to recognize early warning signs, fix errors calmly, and stay consistent.`,
          focus: `risk checks, common pitfalls, and recovery habits`,
        },
        {
          title: `Mastery Routine & Next Steps`,
          summary: `Turn knowledge into a repeatable weekly system with measurable milestones.`,
          focus: `daily checklists, quality verification, and continuous improvement`,
        },
        {
          title: `Real-World Case Studies`,
          summary: `Apply ${topic} across practical community and workplace scenarios.`,
          focus: `scenario analysis and contextual adaptations`,
        },
        {
          title: `Advanced Efficiency & Collaboration`,
          summary: `Coordinate with peers, family, or teammates for reliable outcomes.`,
          focus: `team handoffs, record keeping, and quality standards`,
        },
        {
          title: `Final Synthesis & Action Plan`,
          summary: `Consolidate every principle into a personal 30-day execution plan.`,
          focus: `self-assessment, habit loops, and long-term review`,
        },
      ];

  const scaling = COURSE_DEPTH_SCALING[depth];
  const audience = input.audience?.trim() || "everyday learners";

  const makeLesson = (
    title: string,
    lessonType: GeneratedLessonPayload["lessonType"],
    summary: string,
    focus: string,
    stageTag: string,
    template: LessonSlide["template"],
    questionCount: number,
  ): GeneratedLessonPayload => {
    const slides: LessonSlide[] = [
      {
        ...makeSlide(
          title,
          [
            `Understand the core principles behind ${focus}.`,
            `Tailored for ${audience} learning in ${language}.`,
            `Clear, actionable steps you can apply immediately without jargon.`,
          ],
          `Mastering ${title.toLowerCase()} builds confidence and reduces preventable errors.`,
          `Visual overview diagram for ${title} (${topic})`,
        ),
        template,
        tag: stageTag,
      },
      {
        ...makeSlide(
          `${title}: Action Checklist`,
          [
            `Prepare your short checklist before starting any ${topic} task.`,
            `Verify each milestone as you go instead of waiting until the end.`,
            `Keep simple written or voice notes so progress stays easy to review.`,
          ],
          "Consistent small habits outperform occasional guesswork every time.",
          `Step-by-step action checklist card for ${title}`,
        ),
        template: "pointers_grid",
        tag: `${stageTag} • CHECKLIST`,
      },
    ];

    const audioScript = toSpokenNarration(
      `Welcome to ${title}. In this lesson, we explore ${summary} Pay close attention to ${focus}. Break the process into clear steps, verify your results as you go, and reflect on how you will use this skill in your own routine.`,
    );

    const baseQuestions: GeneratedQuestionPayload[] = [
      {
        topicTag: title,
        prompt: `What is the primary goal of ${title}?`,
        options: [
          "To guess results without checking",
          `To apply ${focus} using clear, repeatable steps`,
          "To skip preparation entirely",
          "To avoid keeping any record of progress",
        ],
        correctIndex: 1,
        explanation: `${title} focuses on structured application of ${focus}.`,
      },
      {
        topicTag: title,
        prompt: `Which habit best reinforces ${title} in everyday practice?`,
        options: [
          "Reviewing a short checklist before and after each task",
          "Ignoring early warning signs",
          "Waiting months before checking results",
          "Mixing unrelated tasks without notes",
        ],
        correctIndex: 0,
        explanation: "Short checklists catch mistakes early and lock in reliable habits.",
      },
      {
        topicTag: title,
        prompt: `When something goes off track during ${title}, what should you do first?`,
        options: [
          "Pause, identify which step deviated, and correct it calmly",
          "Abandon the entire goal permanently",
          "Hide the error from everyone",
          "Repeat the exact same mistake faster",
        ],
        correctIndex: 0,
        explanation: "Calmly inspecting the step where things changed lets you fix the root cause.",
      },
    ];

    return {
      title,
      lessonType,
      estimatedMinutes: 6,
      slides,
      studyNotes: `${title}\n\nSummary: ${summary}\nFocus areas: ${focus}\nAction tip: Apply one concrete step from this lesson within 24 hours.`,
      poll: {
        question: `How confident do you feel applying ${title} right now?`,
        options: [
          "Ready to apply today",
          "Need one more practice run",
          "Still learning the basics",
          "Want to teach someone else",
        ],
        reflectionPrompt: `Write or speak one real situation where you will use ${title}.`,
      },
      audioScript,
      visualPrompt: `Educational diagram illustrating ${title} for ${topic}`,
      questions: baseQuestions.slice(0, Math.max(1, questionCount)),
    };
  };

  // Follow the 4-Module Hybrid 11-Stage Standard Course Blueprint scaled by depth
  const overviewBlueprints = [
    {
      title: `Core Concepts & Mental Model`,
      summary: `Build a clear mental model of ${topic} and its core vocabulary.`,
      focus: `foundational concepts, key terms, and how parts connect`,
    },
    {
      title: `Essential Tools & Setup`,
      summary: `Set up the basic tools and daily structure needed for ${topic}.`,
      focus: `practical setup, simple tracking, and avoiding early friction`,
    },
    {
      title: `Common Patterns & Frameworks`,
      summary: `Recognize recurring patterns and frameworks used in ${topic}.`,
      focus: `pattern recognition, flowcharts, and foundational best practices`,
    },
  ];

  const deepDiveBlueprints = [
    {
      title: `Step-by-Step Daily Execution`,
      summary: `Walk through the repeatable daily workflow for ${topic}.`,
      focus: `daily routine, handoffs, and quality verification`,
    },
    {
      title: `Worked Example & Case Study`,
      summary: `Apply ${topic} to a realistic end-to-end worked example.`,
      focus: `scenario walkthrough, calculations, and practical judgment`,
    },
    {
      title: `Preventing Common Pitfalls`,
      summary: `Spot warning signs early and fix the most frequent mistakes in ${topic}.`,
      focus: `risk checks, troubleshooting, and safe recovery steps`,
    },
    {
      title: `Adapting for Real-World Constraints`,
      summary: `Tailor ${topic} to tight budgets, time limits, and local realities.`,
      focus: `resourceful adaptation and sustainable habits`,
    },
    {
      title: `Scaling & Team Coordination`,
      summary: `Coordinate with family, peers, or staff to sustain ${topic} long term.`,
      focus: `clear roles, review cadences, and shared accountability`,
    },
  ];

  const modules: GeneratedModulePayload[] = [
    {
      title: "Orientation & Purpose",
      summary: `Introduction, clear learning outcomes, why ${topic} matters, and a quick Purpose Check.`,
      lessons: [
        makeLesson(
          `Orientation: Why ${topic} Matters`,
          "poll",
          `Discover what you will master in ${topic}, real-world benefits, and your personal goal.`,
          `course scope, measurable learning outcomes, and everyday impact`,
          "STAGE 1–3 • ORIENTATION",
          "hero_cover",
          3,
        ),
      ],
    },
    {
      title: "Subject Overview",
      summary: `Foundational mental models and core vocabulary for ${topic}.`,
      lessons: overviewBlueprints
        .slice(0, scaling.overviewLessons)
        .map((bp, i) =>
          makeLesson(
            bp.title,
            "slides",
            bp.summary,
            bp.focus,
            `STAGE 5 • OVERVIEW ${i + 1}`,
            i === 0 ? "process_flow" : "split_spotlight",
            2,
          ),
        ),
    },
    {
      title: "Deep Dive",
      summary: `Step-by-step execution, worked examples, and applied mastery in ${topic}.`,
      lessons: deepDiveBlueprints
        .slice(0, scaling.deepDiveLessons)
        .map((bp, i) =>
          makeLesson(
            bp.title,
            i % 2 === 0 ? "slides" : "audio",
            bp.summary,
            bp.focus,
            `STAGE 7 • DEEP DIVE ${i + 1}`,
            i % 2 === 0 ? "split_spotlight" : "myth_vs_fact",
            2,
          ),
        ),
    },
    {
      title: "Review, Final Test & References",
      summary: `One-page cheat sheet recap, readiness checklist, and verified references for ${topic}.`,
      lessons: [
        makeLesson(
          `Review Cheat Sheet & References`,
          "notes",
          `Consolidate every takeaway from ${topic} into a printable 1-page reference before the Final Exam.`,
          `key takeaways, readiness checklist, and trusted sources`,
          "STAGE 9 & 11 • RECAP",
          "cheat_sheet",
          2,
        ),
      ],
    },
  ];

  const targetFinalCount = scaling.finalExamQuestions;
  const finalExam = modules.flatMap((m) => m.lessons.flatMap((l) => l.questions)).slice(0, targetFinalCount);
  while (finalExam.length < targetFinalCount) {
    const num = finalExam.length + 1;
    finalExam.push({
      topicTag: "Synthesis",
      prompt: `Comprehensive Question ${num}: Why is structured, verified practice essential in ${topic}?`,
      options: [
        "It ensures consistent quality and measurable progress",
        "It makes tasks harder on purpose",
        "It removes the need to understand basics",
        "It prevents sharing knowledge with others",
      ],
      correctIndex: 0,
      explanation: "Structured verification builds lasting mastery and trustworthy outcomes.",
    });
  }

  return {
    title: topic.length > 72 ? topic.slice(0, 72) : topic,
    description: `A ${depth}-depth course on ${topic} built on the 4-Module Hybrid 11-Stage Standard Template for ${audience} in ${language}, featuring narrated slides, polls, cheat sheets, weighted quizzes, and certification.`,
    category,
    difficulty: depth === "deep" ? "Intermediate" : "Beginner",
    safetyDisclaimer: inferSafetyDisclaimer(topic),
    modules,
    finalExam,
  };
}
