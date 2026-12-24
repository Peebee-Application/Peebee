import type {LessonSlide,LessonPoll} from "./ai/providers.js";

type PackQuestion={topicTag:string;prompt:string;options:string[];correctIndex:number;explanation:string};
type PackLesson={title:string;lessonType:"slides";estimatedMinutes:number;slides:LessonSlide[];studyNotes:string;poll:LessonPoll;audioScript:string;visualPrompt:string;questions:PackQuestion[]};
export type ReviewedQuickPack={key:string;version:string;title:string;description:string;category:string;difficulty:string;safetyDisclaimer:string;modules:{title:string;summary:string;lessons:PackLesson[]}[];finalExam:PackQuestion[]};
const source="Good Food, Classic Victoria sandwich — https://www.bbcgoodfood.com/recipes/1997/classic-victoria-sandwich";
const ingredientRows=["200 g self-raising flour","200 g softened butter","200 g caster sugar","4 medium eggs","1 teaspoon baking powder","2 tablespoons milk"];
const steps=["Preheat to 190°C conventional / 170°C fan. Prepare two 20 cm round tins with grease and parchment.","Weigh all ingredients, crack eggs into a separate bowl and beat lightly.","Combine the measured ingredients and beat briefly until smooth.","Share the batter equally between tins and level the tops.","Bake on the middle rack; begin checking at about 20 minutes.","Remove with oven gloves when a skewer in the centre comes out clean. Cool on a rack."];
const packQuestion=(topicTag:string,prompt:string,options:string[],correctIndex:number,explanation:string):PackQuestion=>({topicTag,prompt,options,correctIndex,explanation});
const checks=[
  packQuestion("Ingredients","Which flour is specified in this particular sponge formula?",["Self-raising flour","Maize flour","Cornstarch alone"],0,"This formula uses self-raising flour and a small measured amount of baking powder. Different flours need a different formula."),
  packQuestion("Method","What temperature is specified for a fan oven?",["170°C","190°C","230°C"],0,"The cooking temperature is 170°C with a fan or 190°C without one."),
  packQuestion("Doneness","The top looks golden but a skewer comes out with wet batter. What now?",["Serve immediately","Return the cake to the oven for a few minutes and check again","Turn off the oven and frost it"],1,"The centre needs to be fully set; surface colour alone is not enough."),
];
function slide(id:string,heading:string,bullets:string[],takeaway:string,template:LessonSlide["template"]="pointers_grid"):LessonSlide{
  return {id,heading,bullets,takeaway,template,visualPrompt:heading};
}
function checklist(id:string,heading:string,items:string[],takeaway:string):LessonSlide{
  return {...slide(id,heading,items.slice(0,6),takeaway,"cheat_sheet"),checklist:items.map((text,i)=>({id:`${id}-${i+1}`,text}))};
}
export function matchReviewedQuickPack(topic:string,language:string,variationSeed=""):ReviewedQuickPack|null{
  // Narrow opt-in by subject and supported language. Never use this for
  // dietary exclusions, specialized sponge styles, other languages, or exams.
  const normalized=topic.toLowerCase().trim().replace(/[?.!]+$/,"").replace(/\s+/g," ");
  if(!/^english(?:\s*\(.*\))?$/i.test(language.trim())&&!/^en(?:-[a-z]{2})?$/i.test(language.trim()))return null;
  // This reviewed overview deliberately matches a narrow paired topic, not
  // every query mentioning Napoleon, a specialized assignment, or an exam.
  if(/^(?:(?:teach me about|tell me about|explain|study|history of|overview of) )?(?:the )?(?:french revolution (?:and|to|through) napoleon(?: bonaparte)?|french revolution and (?:the )?napoleonic era|napoleon(?: bonaparte)? and (?:the )?french revolution)$/.test(normalized)){
    return frenchHistoryPack(variationSeed);
  }
  if(!/^(?:(?:how (?:do i|can i|to)|teach me(?: how to)?|learn to|i want to) )?(?:bake|make|prepare) (?:a )?(?:(?:basic|simple|plain|vanilla|sponge|victoria) ){0,2}cake(?: at home| from scratch)?$/.test(normalized)&&! /^(?:basic |simple |plain )?sponge cake$/.test(normalized))return null;
  return {
    key:"plain-sponge-cake-en",version:"2026-12-24.1",title:"Bake a simple sponge cake",category:"Practical Skills",difficulty:"Beginner",
    description:"Reviewed recipe-based quick lesson. Two 20 cm sponge layers, with ingredients, equipment, baking steps, doneness checks and troubleshooting. No paid lesson is needed to finish the cake.",
    safetyDisclaimer:"Use oven gloves and adult supervision for young cooks. Do not taste raw batter. Contains wheat, eggs and dairy; this is not an allergen-free recipe.",
    modules:[
      {title:"Gather and measure",summary:"Prepare one two-layer sponge cake.",lessons:[{
        title:"Ingredient and equipment checklist",lessonType:"slides",estimatedMinutes:4,
        slides:[
          checklist("cake-ingredients","Ingredients for two layers",ingredientRows,"Measure ingredients before mixing."),
          checklist("cake-equipment","Equipment and preparation",["Kitchen scale, mixing bowl, whisk or mixer","Two 20 cm round cake tins","Parchment, a little grease, spatula","Oven gloves, cooling rack, clean skewer"],"Keep your hot trays and raw batter separate from ready-to-eat food."),
        ],
        studyNotes:"The six measured ingredients make two sponge layers. Use softened, not melted, butter. Set aside a little extra grease for the tins. This is a single reviewed recipe formula, not a substitution guide.\n\nSources & Further Reading:\n"+source,
        poll:{question:"What will you measure before starting?",options:["All six ingredients","Only the flour","Only the sugar"],reflectionPrompt:"Check your ingredient and equipment lists before switching on the mixer."},
        audioScript:"For this sponge cake weigh two hundred grams each of self-raising flour, butter and caster sugar. Add four eggs, one teaspoon of baking powder and two tablespoons of milk. Set up two twenty-centimetre tins, parchment, oven gloves and a cooling rack. This recipe uses wheat, eggs and dairy.",
        visualPrompt:"real sponge cake ingredients kitchen scale flour butter eggs sugar",questions:[checks[0]]
      }]},
      {title:"Mix and bake",summary:"Use the specified oven setting and sequence.",lessons:[{
        title:"Six baking steps",lessonType:"slides",estimatedMinutes:5,
        slides:[
          slide("cake-heat","Preheat and line the tins",[steps[0],"Place a rack in the middle before the oven is hot."],"The oven should be ready when the batter is mixed.","process_flow"),
          checklist("cake-method","Cook-along checklist",steps,"Do not open the oven repeatedly; check near the end."),
          slide("cake-mix","A smooth batter matters",["Butter should be soft enough to mix easily.","Beat the four eggs before combining; avoid prolonged mixing.","Split the mixture as evenly as you can."],"Even layers cook at a similar pace."),
        ],
        studyNotes:"About 20 minutes is a starting baking time for two 20 cm layers; ovens and tin depth vary. Use a timer, then check the centre. Allow additional minutes only as needed. Avoid touching hot tins or eating uncooked batter.",
        poll:{question:"Which oven setting are you using?",options:["Fan: 170°C","Conventional: 190°C","I need to check the oven type"]},
        audioScript:"Preheat the oven to one hundred and ninety degrees Celsius without a fan, or one hundred and seventy with a fan. Grease and line both tins. Measure ingredients, beat eggs separately and mix until the batter is smooth. Divide the mixture, bake for about twenty minutes and check the centre. Use heatproof gloves.",
        visualPrompt:"real home kitchen cake batter mixing and round cake baking tins",questions:[checks[1]]
      }]},
      {title:"Cool, finish and troubleshoot",summary:"Verify doneness, serve and learn from common mistakes.",lessons:[{
        title:"Check the result",lessonType:"slides",estimatedMinutes:4,
        slides:[
          slide("cake-check","Is the centre cooked?",["The surface should be lightly golden and spring back.","A clean skewer indicates a set centre; wet batter means more oven time.","Let the cake settle before turning it out onto a cooling rack."],"Check the centre, not colour alone.","split_spotlight"),
          slide("cake-troubleshoot","Troubleshooting",["Flat or dense: check freshness and amounts of raising ingredients; avoid excessive mixing.","Dry: check earlier next time and verify oven temperature.","Sunk centre: avoid early oven opening and verify the centre is set."],"Record the actual baking time so your next batch is easier.","myth_vs_fact"),
          checklist("cake-finish","Finish the cake",["Cool both layers completely.","Serve plain or sandwich with your choice of jam.","If adding dairy-based cream, follow its refrigeration instructions.","Clean equipment and note what worked."],"You have a finished cake, not just a recipe outline."),
        ],
        studyNotes:"The sponge can be enjoyed plain or filled once cool. Finishing is optional and requires no additional course. Record what you observe rather than assuming a single cause for every baking problem.",
        poll:{question:"What result will you check first?",options:["Centre cooked","Even layers","Batter texture"]},
        audioScript:"Check that the centre is set. A wet skewer means bake for a little longer and test again. Lift the tins with gloves. Cool the layers fully before serving plain or adding jam. If the cake is dense or dry, check measurements and oven time before changing the recipe.",
        visualPrompt:"real baked plain Victoria sponge layers cooling on wire rack",questions:[checks[2]]
      }]},
    ],finalExam:checks,
  };
}

// Reviewed source links are retained with each independently written lesson.
// These are not a claim of formal syllabus coverage or permission to copy
// the referenced pages/images. The actual image provider verifies each asset.
const historyRefs={
  assembly:"French National Assembly — Revolution, 1789–1799: https://www2.assemblee-nationale.fr/decouvrir-l-assemblee/juniors/histoire/1789-1799-la-revolution-francaise",
  rights:"French National Assembly — Declaration of Rights, August 1789: https://www.assemblee-nationale.fr/dyn/histoire-et-patrimoine/revolution-francaise/la-declaration-des-droits-de-l-homme-et-du-citoyen",
  empire:"Vie publique — Consulate and First Empire, 1799–1815: https://www.vie-publique.fr/fiches/268948-consulat-et-premier-empire-lautoritarisme-napoleonien-1799-1815",
  foundation:"Fondation Napoléon — From revolution to the 1799 change of government: https://napoleon.org/enseignants/documents/1799-le-coup-detat-du-18-brumaire-le-general-napoleon-bonaparte-prend-le-pouvoir-cours/",
  timeline:"Fondation Napoléon — Consulate and First Empire chronology: https://www.napoleon.org/en/young-historians/napodoc/timeline-consulate1st-french-empire/",
};
function reviewedLesson(title:string,slides:LessonSlide[],notes:string,refs:string[],poll:LessonPoll,questions:PackQuestion[],visualPrompt:string):PackLesson{
  return {title,lessonType:"slides",estimatedMinutes:6,slides,studyNotes:notes+"\n\nSources & Further Reading:\n"+refs.join("\n"),
    poll,audioScript:notes,visualPrompt,questions};
}
function story(id:string,heading:string,events:{year:string;event:string;detail:string}[],takeaway:string):LessonSlide{
  return {...slide(id,heading,events.map(e=>e.year+" — "+e.event),takeaway,"timeline_story"),
    items:events.map((e,i)=>({id:id+"-"+i,badge:e.year,title:e.event,subtitle:e.detail}))};
}
const dawn=[
  {year:"1789",event:"Representative assembly",detail:"Delegates demand a constitution; political authority is contested."},
  {year:"1789",event:"Rights declaration",detail:"The Assembly sets out rights and the principle of national sovereignty."},
  {year:"1791",event:"Constitutional monarchy",detail:"A new constitutional framework limits royal power."},
  {year:"1792",event:"Republic",detail:"The monarchy is abolished as revolutionary politics and war intensify."},
];
const empire=[
  {year:"1799",event:"Consulate",detail:"Bonaparte takes power and becomes the dominant consul."},
  {year:"1804",event:"Civil Code and Empire",detail:"Legal reform and the imperial political system coexist."},
  {year:"1814",event:"First abdication",detail:"Napoleon leaves power after defeat; the monarchy returns."},
  {year:"1815",event:"Return and final defeat",detail:"The brief Hundred Days end after Waterloo and another abdication."},
];
const hq=[
  packQuestion("Causes","Why is a single-cause explanation of the French Revolution inadequate?",["Finance, inequality and political legitimacy interacted","Only one person's decision mattered","The empire had already fallen"],0,"Political and social pressures reinforced one another; avoid treating a complex change as inevitable."),
  packQuestion("Chronology","Which comes first: the rights declaration or the republic?",["Republic","Rights declaration","Both occurred in 1804"],1,"The declaration was adopted during 1789; the republic followed in 1792."),
  packQuestion("Continuity","How can the Civil Code coexist with authoritarian rule?",["Legal reform and political freedom are different questions","A code guarantees universal voting rights","An emperor cannot issue civil laws"],0,"Assess what changed in law separately from who held political power."),
  packQuestion("Chronology","Which event anchors the end of Napoleon's return to power?",["The 1789 Assembly","The 1799 Consulate","Waterloo in 1815"],2,"His return from exile in 1815 ended after Waterloo; the earlier dates belong to different phases."),
];
function frenchHistoryPack(seed:string):ReviewedQuickPack{
  // Stable per course, not based on the learner's identity, private notes or
  // another learner's answers. A retry keeps the same route and facts.
  let hash=0;for(const c of seed)hash=(Math.imul(hash,31)+c.charCodeAt(0))|0;
  const compare=(hash&1)===1;
  const causes=reviewedLesson("Why the old order broke down",[
    slide("fr-causes","Pressure from several directions",["State debt and tax disputes weakened the monarchy.","Unequal social privileges made reform contentious.","Scarcity and high food prices aggravated everyday hardship.","Political arguments about representation and rights challenged existing authority."],"Distinguish background pressures from the events of 1789.","pointers_grid"),
    {...slide("fr-reason","Test a historical explanation",["Suppose a historian claims that food prices alone explain everything. What evidence could complicate that claim?","Think about political representation and state finances too."],"A useful explanation connects evidence across categories.","scenario_quiz"),
      decision:{prompt:"Which interpretation is better supported?",choices:[
        {id:"fr-one",label:"One cause accounts for all events",isBest:false,feedback:"A single factor cannot account for the political changes and their timing."},
        {id:"fr-many",label:"Several pressures interacted",isBest:true,feedback:"This connects economic, social and political evidence without making the outcome inevitable."},
      ]}},
  ],"The Revolution was not inevitable or the work of one person. A financial crisis, resistance to unequal privilege, economic hardship and struggles over representation helped create a breakdown of royal authority. Explain how TWO pressures interacted in your own words.",[historyRefs.assembly],{question:"What evidence would you compare first?",options:["Tax and debt","Political representation","Food prices"],reflectionPrompt:"Describe how your chosen factor interacted with another."},[hq[0]],"French Estates General 1789 historical painting");
  const changes=reviewedLesson("From rights to republic",[
    story("fr-1789","Track the first changes",dawn,"A declaration of rights and a republic are separate historical events."),
    slide("fr-rights","Rights in principle and in practice",["The 1789 declaration challenged inherited privilege and made the nation a source of political authority.","Rights and political participation were not equally realized for all people."],"A document's promise does not prove its full implementation.","split_spotlight"),
  ],"During 1789, the representative assembly challenged the king's authority and proclaimed civil rights. The 1791 constitution retained a monarchy; the 1792 republic replaced it. Compare stated principles with political arrangements rather than equating all these events.",[historyRefs.assembly,historyRefs.rights],{question:"Which change most interests you?",options:["Constitution","Rights","Republic"],reflectionPrompt:"Identify one difference between the constitutional monarchy and republic."},[hq[1]],"Declaration of Rights of Man and Citizen 1789 historical print");
  const endings=reviewedLesson("Napoleon: reform and concentration of power",[
    story("fr-empire","From consul to emperor and defeat",empire,"The 1799 Consulate, the 1804 Empire and the 1815 defeat are different stages."),
    slide("fr-law","Change and continuity",["The Civil Code reorganized civil law and protected aspects of legal equality.","Authority increasingly centred on Napoleon; constitutional forms did not guarantee representative government.","Military expansion and eventual defeat changed France's place in Europe."],"Legal modernization does not automatically mean political freedom.","split_spotlight"),
  ],"In 1799, Bonaparte became the dominant figure of the Consulate. The Civil Code and the Empire followed in 1804. He abdicated in 1814, returned briefly in 1815 and left power again after Waterloo. His period combined lasting civil reforms with concentrated political power.",[historyRefs.foundation,historyRefs.empire,historyRefs.timeline],{question:"Which contrast should a historian explore?",options:["Legal reform and political power","Republic and empire","Expansion and defeat"],reflectionPrompt:"Give evidence on both sides of the contrast."},[hq[2],hq[3]],"Napoleon Bonaparte First Consul portrait public domain historical painting");
  const evidence=reviewedLesson("Compare two political systems",[
    slide("fr-compare","Start from a historical puzzle",["1789: rights and national sovereignty challenged privilege.","1792: the monarchy gave way to a republic.","1799 and 1804: the Consulate concentrated authority; an empire followed."],"Changes in institutions and the ideals used to justify them are not the same.","split_spotlight"),
    {...slide("fr-argument","Evidence challenge",["Compare the declaration of rights with the later concentration of executive authority.","Separate what a source says from what its government actually did."],"Build an argument, not a list of dates.","scenario_quiz"),decision:{prompt:"Which evidence best tests continuity and change?",choices:[
      {id:"fr-evidence-pair",label:"Read a rights document alongside a later constitutional history",isBest:true,feedback:"The pair lets you compare principles and institutions at different moments."},
      {id:"fr-evidence-portrait",label:"Look only at a portrait of Napoleon",isBest:false,feedback:"A portrait may reveal representation of power, but cannot alone establish legal rights or how institutions worked."},
    ]}},
  ],"Begin with a comparison question: did legal reforms also mean wider political participation? Consult the rights declaration and the account of the Consulate. Explain a continuity and a change using specific dates, acknowledging limits to the evidence.",[historyRefs.rights,historyRefs.empire],{question:"What kind of evidence would you use?",options:["Legal text","Political institutions","Both"],reflectionPrompt:"Acknowledge the limits of your evidence."},[hq[2]],"historical print French declaration 1789 and Napoleon portrait");
  const revise=reviewedLesson("Build a defensible timeline and explanation",[
    story("fr-review","Essential milestones",[
      {year:"1789",event:"Revolution begins",detail:"Representative authority and rights challenged the old order."},
      {year:"1792",event:"Republic",detail:"Royal government was abolished."},
      {year:"1799",event:"Consulate",detail:"Bonaparte became dominant."},
      {year:"1804",event:"Empire and Civil Code",detail:"Civil reforms and political power developed together."},
      {year:"1815",event:"Waterloo and abdication",detail:"The imperial return ended."},
    ],"Use the sequence to support an explanation, not as a substitute for one."),
    checklist("fr-evidence-check","Write a short evidence-based answer",["State two causes of the revolutionary crisis.","Explain the change from monarchy to republic.","Explain one legal change and one political contrast under Napoleon.","Check the five dates and cite the relevant source."],"A good argument makes claims, connects evidence and acknowledges complexity."),
  ],"Explain how the crisis of 1789 opened a period of political experimentation, how the republic emerged in 1792 and how Napoleon's political dominance changed the revolutionary settlement. Check your explanation against the source links.",[historyRefs.assembly,historyRefs.foundation,historyRefs.timeline],{question:"What do you need to revise?",options:["Causes","Chronology","Law and power"],reflectionPrompt:"Use source links to check one claim."},[hq[0],hq[1],hq[3]],"French Revolution historical artwork National Assembly and Napoleonic era");
  const module=(title:string,summary:string,...lessons:PackLesson[])=>({title,summary,lessons});
  return {key:"french-revolution-napoleon-en",version:"2026-12-24.1-"+(compare?"evidence":"chronology"),title:"French Revolution and Napoleon: 1789–1815",category:"History",difficulty:"Beginner",
    description:compare?"Reviewed historical overview · evidence and comparison route. Compare rights, institutions and chronology.":"Reviewed historical overview · chronological route. Follow causes, revolutionary institutions and the Napoleonic era.",
    safetyDisclaimer:"",modules:compare?[
      module("Explain the puzzle","Compare rights and political power.",evidence),
      module("Investigate the context","Explore causes and institutional change.",causes,changes),
      module("Build your argument","Check the Napoleonic period and synthesize.",endings,revise),
    ]:[
      module("Why the Revolution began","Connect social, economic and political causes.",causes),
      module("Revolutionary political change","Follow the events of 1789–1792.",changes),
      module("From Consulate to Empire","Explore law, political power and defeat.",endings),
    ],finalExam:hq};
}

/** Representative S4 physics trial, not the complete curriculum or exam. */
export function matchReviewedPhysicsPreview(input:{topic:string;language:string;curriculum?:string;priorKnowledge?:string;studyTime?:string}):ReviewedQuickPack|null{
 const topic=input.topic.trim().toLowerCase().replace(/[?.!]+$/,"").replace(/\s+/g," ");
 const curr=(input.curriculum??"").trim().toLowerCase();
 if(!/^(?:english(?:\s*\(.*\))?|en(?:-[a-z]{2})?)$/i.test(input.language.trim()))return null;
 // Accept a subject-qualified natural topic with a generic Uganda S4 curriculum,
 // while retaining an explicit curriculum, grade and conflict guard.
 const explicitPhysicsTopic=/^(?:s\.?\s*4|senior (?:4|four)) physics\s+/.test(topic);
 const genericS4Curriculum=/^(?:(?:uganda|ugandan|ncdc|uneb|uce)\s+)+(?:s\.?\s*4|senior (?:4|four))$/.test(curr);
 if(!/\b(?:uganda|ugandan|ncdc|uneb|uce)\b/.test(curr)||!/\b(?:s\.?\s*4|senior (?:4|four))\b/.test(curr)||(!/\bphysics\b/.test(curr)&&!(genericS4Curriculum&&explicitPhysicsTopic)))return null;
 if(/\b(?:uace|a[ -]?level|upper secondary|primary|old curriculum|igcse|gcse|cambridge|aep|s\.?\s*[12356]|senior (?:[12356]|one|two|three|five|six))\b/.test(curr))return null;
 const scopedTopic=explicitPhysicsTopic?topic.replace(/^(?:s\.?\s*4|senior (?:4|four)) physics\s+/,""):topic;
 if(!/^(?:ohm['’]?s law(?: and resistance)?|voltage and resistance|physics exam(?:ination)? (?:revision|preparation)|physics revision)$/.test(scopedTopic))return null;
 const prior=(input.priorKnowledge??"").toLowerCase();
 // Use the intake only to select a route; don't put raw learner diagnostics
 // or their personal details into shared educational material.
 const revision=/\b(?:already|studied|familiar|revision|confident|know the basics)\b/.test(prior)&&!/\b(?:not|never|no)\b/.test(prior);
 const sessionMinutes=Number((input.studyTime??"").match(/^\s*(\d{1,3})\s*(?:min(?:ute)?s?)\b/i)?.[1]??0);
 const shortSession=sessionMinutes>0&&sessionMinutes<=15;
 const refs=[
  "NCDC Uganda — Physics syllabus, 2019, PDF page 48 (S4 voltage and resistance): https://ncdc.go.ug/wp-content/uploads/2024/02/PHYSICS_Syllabus_compressed.pdf#page=48",
  "UNEB — Lower Secondary sample assessment materials, March 2024: https://uneb.ac.ug/2024/03/26/nlsc_sample_papers/",
 ];
 const qs=[
  packQuestion("Ohm’s law","A resistor has 6 V across it and carries 0.30 A. What is its resistance?",["1.8 Ω","20 Ω","2 Ω"],1,"R=V/I=6/0.30=20 Ω. Voltage divided by current has units of ohms."),
  packQuestion("Graph interpretation","On a graph with voltage on the vertical axis and current on the horizontal axis, what does a straight line's slope represent?",["Resistance","Electric charge","Time"],0,"For an ohmic component at constant temperature, V/I is its resistance."),
  packQuestion("Series circuits","Two resistors of 4 Ω and 6 Ω are in series. What is the total resistance?",["2.4 Ω","2 Ω","10 Ω"],2,"Series resistances add: 4+6=10 Ω."),
  packQuestion("Parallel circuits","Two identical 10 Ω resistors are connected in parallel. What is the equivalent resistance?",["20 Ω","5 Ω","10 Ω"],1,"Two equal resistors in parallel have half the resistance of one. You can also use 1/R=1/10+1/10."),
 ];
 const concept=reviewedLesson("Voltage, current and resistance",[
  slide("phys-concepts","Understand the three quantities",["Voltage (V): energy transferred per unit charge.","Current (A): rate of charge flow.","Resistance (Ω): opposition to current; for an ohmic component at constant temperature, V=IR."],"Name the quantity and unit before substituting numbers.","pointers_grid"),
  {...slide("phys-diagram","Read a simple low-voltage circuit",["Imagine a cell, switch, resistor and ammeter in one series path.","The voltmeter measures potential difference across the resistor, in parallel.","A higher voltage across the same ohmic resistor produces a larger current."],"Use a circuit representation, not work on mains electricity.","process_flow"),
    items:[{id:"phys-cell",title:"Low-voltage cell",subtitle:"Provides potential difference"},{id:"phys-resistor",title:"Resistor + series ammeter",subtitle:"Ammeter measures the current in the path"},{id:"phys-meter",title:"Parallel voltmeter",subtitle:"Measures voltage across the resistor"}]},
 ],"At this level, distinguish measured current from voltage and resistance. In an original example, 6 V and 0.30 A imply 20 Ω. The relationship assumes an ohmic resistor at constant temperature. This learning example uses a hypothetical low-voltage circuit, not mains wiring.",refs,{question:"Which quantity would you revise first?",options:["Voltage","Current","Resistance"],reflectionPrompt:"Explain each quantity in your own words with its unit."},[qs[0]],"educational low voltage circuit diagram resistor ammeter voltmeter");
 const graph=reviewedLesson("Interpret a voltage–current graph",[
  {...slide("phys-chart","Read the slope",["Illustrative points: 0.10 A → 2 V, 0.20 A → 4 V, 0.30 A → 6 V, 0.40 A → 8 V.","Compute V/I for two different points and compare.","A constant slope of 20 V/A is 20 Ω."],"The data are a constructed example, not experimental measurements.","chart_visual"),
    chart:{type:"line",title:"Illustrative voltage against current (A)",unit:"V",isIllustrative:true,source:"Illustrative example — not measured data",accessibleSummary:"At currents 0.10, 0.20, 0.30 and 0.40 amperes, voltages are 2, 4, 6 and 8 volts; slope equals 20 ohms.",series:[{label:"0.10 A",value:2},{label:"0.20 A",value:4},{label:"0.30 A",value:6},{label:"0.40 A",value:8}]}},
  {...slide("phys-choice","Choose the correct calculation",["A learner divides current by voltage and reports resistance.","Check the equation and units before correcting the result."],"V/I gives resistance; I/V gives conductance.","scenario_quiz"),
    decision:{prompt:"For 4 V and 0.20 A, what should you calculate?",choices:[{id:"phys-correct",label:"4 ÷ 0.20 = 20 Ω",isBest:true,feedback:"Correct. With V on the vertical axis, its ratio to I is resistance."},{id:"phys-inverse",label:"0.20 ÷ 4 = 0.05 Ω",isBest:false,feedback:"That ratio is conductance, not resistance. Reverse the division and check the units."}]}},
 ],"The four chart points are an illustrative mathematical example. Calculate the slope as change in voltage divided by change in current; it is 20 ohms. A non-ohmic component need not produce a straight line. Do not represent these numbers as measured results.",refs,{question:"What does the slope in this graph show?",options:["Resistance","Energy alone","Elapsed time"]},[qs[1]],"illustrative educational chart voltage current resistance");
 const practice=reviewedLesson("Apply the ideas and revise",[
  slide("phys-series","Worked numerical comparisons",["Series: 4 Ω + 6 Ω = 10 Ω. With 5 V across both, total current is 5/10 = 0.5 A.","Parallel: for equal 10 Ω resistors, equivalent resistance is 5 Ω. With 5 V across the pair, total current is 1 A.","Check that equivalent parallel resistance is less than either individual resistance."],"Choose the correct relationship for the actual circuit.","split_spotlight"),
  checklist("phys-revise","Revision checklist",["Identify the known quantities and their units.","Sketch or describe the circuit arrangement.","Write the relationship before substitution.","Check the result and explain why it is reasonable.","Revisit the question you missed using the feedback."],"Use original practice rather than memorizing an answer key."),
 ],"In a series path, total resistance is the sum. In parallel, add reciprocals and invert. For equal ten-ohm resistors, the result is five ohms. Compare the new result with a single resistor. These are original practice examples, not official examination questions.",refs,{question:"Which practice will you repeat?",options:["Series","Parallel","Graph and units"],reflectionPrompt:"Review the worked example before trying again."},[qs[2],qs[3]],"low-voltage educational circuit series and parallel comparison");
 return {key:"uganda-s4-physics-resistance-preview-en",version:"2026-12-24.1-"+(revision?"revision":"foundation"),title:"S4 Physics: voltage and resistance preview",category:"Physics",difficulty:revision?"Intermediate":"Beginner",
   description:"Representative Deep Learn preview for NCDC Uganda S4 Physics, reviewed PDF page 48. "+(revision?"Revision-first route: test your understanding, then revisit concepts.":"Foundation-first route: understand the quantities before applying them.")+" This is a focused preview, not full examination preparation or an official qualification."+(shortSession?" Short study session: do the first module now and resume the remaining modules later.":""),
   safetyDisclaimer:"Educational low-voltage examples only. Do not work on mains electricity. Use teacher-supervised practical activities.",
   modules:revision?[{title:"Test your current understanding",summary:"Interpret an example and identify gaps.",lessons:[graph]},{title:"Review the ideas",summary:"Strengthen the explanations.",lessons:[concept]},{title:"Apply and revise",summary:"Work through two circuit comparisons.",lessons:[practice]}]:[{title:"Build the concepts",summary:"Connect variables, symbols and units.",lessons:[concept]},{title:"Read the evidence",summary:"Use an illustrative graph and feedback.",lessons:[graph]},{title:"Apply and revise",summary:"Work through two circuit comparisons.",lessons:[practice]}],finalExam:qs};
}
