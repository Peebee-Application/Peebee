/**
 * Manually reviewed official reference catalogue. Link to NCDC's own
 * documents; do not download/cache or reproduce copyrighted syllabus text.
 * Subject and selected page matches are evidence of reference selection,
 * not a certification that the generated course covers the whole syllabus.
 */
type Subject={name:string;match:RegExp;file:string;edition:string;guidance:string};
const base="https://ncdc.go.ug/wp-content/uploads/2024/02/";
const subjects:Subject[]=[
  {name:"Physics",match:/\bphysics\b/i,file:"PHYSICS_Syllabus_compressed.pdf",edition:"2019",guidance:"Use original measurement questions, practical investigation, evidence interpretation and everyday applications."},
  {name:"Mathematics",match:/\b(?:mathematics|maths|math)\b/i,file:"Mathematics_Syllabus_compressed.pdf",edition:"2019",guidance:"Use original worked examples, reasoning, graphs, measurement, data interpretation and real-life problems."},
  {name:"Biology",match:/\bbiology\b/i,file:"Biology_Syllabus_compressed.pdf",edition:"2019",guidance:"Use original observational tasks, scientific explanations, labelled diagrams and appropriate health and environmental examples."},
  {name:"Chemistry",match:/\bchemistry\b/i,file:"CHEMISTRY_SYLLABUS_compressed.pdf",edition:"2019",guidance:"Connect chemical principles to safe observation, representations, balanced equations and evidence. Do not prescribe unsafe experiments."},
  {name:"Geography",match:/\bgeography\b/i,file:"Georgraphy-Syllabus.pdf",edition:"2019",guidance:"Use map interpretation, original geographical data exercises and relationships between people and natural environments."},
  {name:"History and Political Education",match:/\b(?:history|political education)\b/i,file:"Olevel-History-syllabus-June-2023.pdf",edition:"2019 text, file named June 2023",guidance:"Distinguish primary and secondary sources, ordered events, historical perspectives and civic reasoning. Do not claim a particular world-history topic is an official unit unless checked."},
  {name:"Literature in English",match:/\b(?:literature(?: in english)?|english literature)\b/i,file:"LITERATURE_SYLLABUS.pdf",edition:"2019",guidance:"Develop interpretation, evidence-based discussion, original summaries and analysis of theme, character and language. Do not copy protected works."},
  {name:"English Language",match:/\benglish(?: language)?\b/i,file:"ENGLISH_SYLLABUS_compressed.pdf",edition:"2019",guidance:"Use original communication, comprehension, speaking and writing practice appropriate to the learner."},
  {name:"Entrepreneurship",match:/\b(?:entrepreneurship|entrepreneurial education)\b/i,file:"ENTREPRENEURSHIP_SYLLABUS_compressed.pdf",edition:"2019",guidance:"Use original opportunities, budgeting, product design, local-business scenarios and practical decision-making."},
  {name:"ICT",match:/\b(?:ict|information and communication technology)\b/i,file:"ICT_Syllabus.pdf",edition:"revised lower-secondary catalogue",guidance:"Use applied digital literacy, responsible device use, information handling and practice with accessible alternatives."},
  {name:"General Science",match:/\bgeneral science\b/i,file:"GENERAL-SCIENCE-syllabus.pdf",edition:"revised lower-secondary catalogue",guidance:"Apply accessible inquiry, safe observation and everyday scientific reasoning; do not substitute this for a different school science syllabus."},
];

const assessment={title:"UNEB – New Lower Secondary sample assessment materials (26 March 2024)",url:"https://uneb.ac.ug/2024/03/26/nlsc_sample_papers/"};
const noMatch={references:[] as {title:string;url:string}[],guidance:"No reviewed exact curriculum match. Teach the requested subject as general study; do not claim official alignment or invent an edition.",disclosure:"General study: the requested curriculum or edition could not be verified."};
function findSubjects(text:string){
  const found=subjects.filter(s=>s.match.test(text));
  // English language is separate from literature in English.
  return found.some(s=>s.name==="Literature in English")?found.filter(s=>s.name!=="English Language"):found;
}
type ObjectiveAnchor={subject:string;pattern:RegExp;page:number;label:string;checks:string};
// These page-specific checks are original paraphrases of a narrow reviewed
// competency, not copies of syllabus activities or exam questions.
const reviewedS4:ObjectiveAnchor[]=[
  {subject:"Mathematics",pattern:/\b(?:composite functions?|inverse functions?|function composition)\b/i,page:58,label:"S4 composite and inverse functions",checks:"Interpret function notation, evaluate one function followed by another, find an inverse in a suitable domain and compare its graph with the original. Invent new problems and explain reasoning."},
  {subject:"Mathematics",pattern:/\b(?:linear programming|feasible region|optimization inequalities|optimisation inequalities)\b/i,page:60,label:"S4 linear programming",checks:"Turn a new real-life constraint scenario into inequalities, graph the admissible region and interpret the optimum. Supply original numerical examples and feasibility checks."},
  {subject:"Biology",pattern:/\b(?:food chains?|food webs?|trophic levels?|carbon cycle)\b/i,page:48,label:"S4 ecosystem feeding and carbon cycling",checks:"Represent feeding relationships with an original local ecosystem example, interpret producer/consumer relationships and a numerical pyramid, and explain how carbon moves through organisms and the atmosphere. Do not copy assessment material."},
];

export function curriculumReferences(topic:string,curriculum?:string){
  const wanted=(curriculum??"").trim();
  if(!wanted)return {references:[] as {title:string;url:string}[],guidance:"",disclosure:""};
  const evidence=wanted+" "+topic;
  const ugandan=/\b(?:uganda|ugandan|ncdc|uneb|uce|nlsc)\b/i.test(wanted);
  const secondary=/\b(?:lower secondary|nlsc|uce|o[ -]?level)\b/i.test(wanted)||/\b(?:s\.?[ ]?[1-4]|senior [1-4]|senior (?:one|two|three|four))\b/i.test(evidence);
  const excluded=/\b(?:uace|a[ -]?level|upper secondary|senior [56]|s\.?[ ]?[56]|accelerated|aep|old curriculum|primary|international|igcse|gcse|cambridge)\b/i.test(evidence);
  if(!ugandan||!secondary||excluded)return noMatch;
  const fromCurriculum=findSubjects(wanted),matches=fromCurriculum.length?fromCurriculum:findSubjects(topic);
  if(matches.length!==1)return noMatch;
  const subject=matches[0];
  const url=base+subject.file;
  const references=[{title:`NCDC Uganda – Lower Secondary ${subject.name} syllabus (${subject.edition})`,url},assessment];
  const senior4=/\b(?:s\.?[ ]?4|senior 4|senior four)\b/i.test(evidence);
  // Avoid contradictory subject/grade requests and never infer S4 from UCE alone.
  const otherGrade=/\b(?:s\.?[ ]?[1-3]|senior [1-3]|senior (?:one|two|three))\b/i.test(wanted);
  const anchors=senior4&&!otherGrade?reviewedS4.filter(a=>a.subject===subject.name&&a.pattern.test(topic)):[];
  for(const a of anchors)references.push({title:`NCDC Uganda – ${a.label}, selected competency page`,url:`${url}#page=${a.page}`});
  return {
    references,
    guidance:`Reviewed reference: Uganda lower-secondary ${subject.name}. ${subject.guidance} ${anchors.map(a=>a.checks).join(" ")} Curriculum and UNEB sample assessment guidance are distinct. Do not assert full or current official objective coverage and do not reproduce syllabus pages or exam materials.`,
    disclosure:`Independent study with NCDC ${subject.name} and UNEB (2024 sample assessment guidance) references.${anchors.length?" Selected S4 competency references are available; this is not a complete mapping.":""} Exact current syllabus coverage has not been verified.`,
  };
}
