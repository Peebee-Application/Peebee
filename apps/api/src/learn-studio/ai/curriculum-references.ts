/**
 * Curated, explicit matches only. This is a reference catalogue, not a
 * certification of full syllabus coverage. NCDC's copyrighted PDF is linked,
 * not copied into the cache or course. Additional editions must be reviewed
 * before adding them to this catalogue.
 */
export function curriculumReferences(topic: string, curriculum?: string) {
  const wanted = (curriculum ?? "").trim();
  if (!wanted) return { references: [] as { title: string; url: string }[], guidance: "", disclosure: "" };
  const evidence = wanted + " " + topic;
  const ugandan = /\b(?:uganda|ugandan|ncdc|uneb|uce|nlsc)\b/i.test(wanted);
  const secondary = /\b(?:lower secondary|nlsc|uce|o[ -]?level)\b/i.test(wanted) || /\b(?:s\.?[ ]?[1-4]|senior [1-4]|senior (?:one|two|three|four))\b/i.test(evidence);
  const excluded = /\b(?:uace|a[ -]?level|upper secondary|accelerated|aep|old curriculum|primary)\b/i.test(evidence);
  if (ugandan && secondary && !excluded && /\bphysics\b/i.test(evidence)) {
    return {
      references: [
        { title: "NCDC Uganda – Lower Secondary Physics (2019 syllabus)", url: "https://ncdc.go.ug/wp-content/uploads/2024/02/PHYSICS_Syllabus_compressed.pdf" },
        { title: "UNEB – New Lower Secondary sample assessment materials (26 March 2024)", url: "https://uneb.ac.ug/2024/03/26/nlsc_sample_papers/" },
      ],
      guidance: "These are distinct curriculum and assessment references. Use practical investigation, measurement, interpreting evidence and real-world applications of physics. Generate original practice, not copied exam papers. Reference the published edition; do not assert full or current official objective coverage.",
      disclosure: "Independent study with references to NCDC (2019 Physics syllabus) and UNEB (2024 sample assessment guidance). Exact current syllabus coverage has not been verified.",
    };
  }
  return { references: [], guidance: "No reviewed exact curriculum match. Teach the requested subject as general study; do not claim official alignment or invent an edition.", disclosure: "General study: the requested curriculum or edition could not be verified." };
}
