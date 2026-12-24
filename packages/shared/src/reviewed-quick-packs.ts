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
export function matchReviewedQuickPack(topic:string,language:string):ReviewedQuickPack|null{
  // Narrow opt-in by subject and supported language. Never use this for
  // dietary exclusions, specialized sponge styles, other languages, or exams.
  const normalized=topic.toLowerCase().trim().replace(/[?.!]+$/,"").replace(/\s+/g," ");
  if(!/^english(?:\s*\(.*\))?$/i.test(language.trim())&&!/^en(?:-[a-z]{2})?$/i.test(language.trim()))return null;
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
