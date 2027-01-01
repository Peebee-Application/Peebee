/**
 * Peebee Learn — Adaptive Lesson Template & Dynamic Quiz Contracts (v1)
 *
 * Shared types for the 40-template catalogue (8 families × 5 templates),
 * independent audience/stage availability tags, Phase 1 structured payloads,
 * and the minimal privacy-aware evidence contract.
 */

export type TemplateFamilyId =
  | "general"
  | "discover"
  | "understand"
  | "compare"
  | "experiment"
  | "practice"
  | "apply"
  | "assess";

/**
 * Audience / availability tags — intentionally distinct from `TemplateFamilyId`.
 * `universal` means cross-stage availability; `general` is Family A's ID.
 */
export type AudienceStageTag =
  | "sprouts"
  | "foundations"
  | "academy"
  | "campus"
  | "skills"
  | "universal";

export type LearningModeTag =
  | "self_paced"
  | "guided"
  | "practice"
  | "diagnostic"
  | "formal";

export type TemplateReleaseStatus = "released" | "beta" | "planned" | "disabled";

export interface TemplateReleaseGates {
  schemaValidated: boolean;
  visualChecked: boolean;
  a11yChecked: boolean;
  educatorReviewed: boolean;
}

export interface LearnTemplateOverride {
  releaseStatus: "released" | "beta" | "disabled";
  aiSelectable: boolean;
  pinnedVersion?: string;
  releaseGates?: TemplateReleaseGates;
}

export interface LearnTemplatesConfig {
  overrides: Partial<Record<AdaptiveTemplateId, LearnTemplateOverride>>;
}

export type EvidenceStage =
  | "visited"
  | "interacted"
  | "studied"
  | "submitted"
  | "reviewed"
  | "mastered";

export type EvidencePrivacyScope =
  | "learner_private"
  | "assigned_educator"
  | "school_official"
  | "guardian_permitted";

export interface TemplateCapabilities {
  touch: boolean;
  keyboard: boolean;
  nonDragAlternative: boolean;
  print: boolean;
  offline: boolean;
  mediaOptional: boolean;
  voiceDictation?: boolean;
}

export interface TemplateDeviceLayouts {
  phone: string;
  tablet: string;
  desktop: string;
}

export interface TemplateEvidencePolicy {
  stagesEmitted: EvidenceStage[];
  summary: string;
  privacyScope: EvidencePrivacyScope;
  formalGradeByDefault: boolean;
  retentionNote: string;
}

export interface LessonTemplateDefinition {
  /** Catalogue number "01".."40" */
  number: string;
  templateId: AdaptiveTemplateId;
  version: string;
  family: TemplateFamilyId;
  label: string;
  learningPurpose: string;
  exampleTopic: string;
  stages: AudienceStageTag[];
  subjectTags: string[];
  learningModes: LearningModeTag[];
  ageRestrictions?: string;
  capabilities: TemplateCapabilities;
  deviceLayouts: TemplateDeviceLayouts;
  evidencePolicy: TemplateEvidencePolicy;
  legacyAliases: string[];
  fallbackTemplateId: AdaptiveTemplateId;
  releaseStatus: TemplateReleaseStatus;
  aiSelectable: boolean;
  teacherOverridable: boolean;
  reviewerNote?: string;
}

export type AdaptiveTemplateId =
  // Family A — General / Universal (01-05)
  | "playable_narrated_lesson"
  | "interactive_textbook"
  | "illustrated_explainer"
  | "knowledge_cards"
  | "lesson_recap"
  // Family B — Discover (06-10)
  | "explorer_map"
  | "hotspot_scene"
  | "virtual_museum"
  | "picture_detective"
  | "discovery_grid"
  // Family C — Understand (11-15)
  | "interactive_timeline"
  | "connected_process_flow"
  | "mind_map_explorer"
  | "layered_diagram"
  | "worked_example"
  // Family D — Compare (16-20)
  | "side_by_side_comparison"
  | "before_after_slider"
  | "comparison_matrix"
  | "venn_builder"
  | "ranking_ladder"
  // Family E — Experiment (21-25)
  | "predict_and_reveal"
  | "variable_explorer"
  | "virtual_manipulatives"
  | "measurement_lab"
  | "virtual_experiment_notebook"
  // Family F — Practice (26-30)
  | "matching_board"
  | "sorting_baskets"
  | "trace_and_draw"
  | "sequence_builder"
  | "practice_sheet"
  // Family G — Apply (31-35)
  | "branching_scenario"
  | "case_study_investigation"
  | "role_play_dialogue"
  | "practical_workshop"
  | "guided_project"
  // Family H — Assess (36-40)
  | "quick_knowledge_check"
  | "diagnostic_check"
  | "exam_simulator"
  | "practical_assessment"
  | "portfolio_assessment"
  // Template pack (41-48)
  | "myth_buster"
  | "safety_procedure"
  | "local_glossary"
  | "faq_drawer"
  | "tips_and_mistakes"
  | "money_calculator"
  | "reflection_journal"
  | "story_panels";

export type LegacySlideTemplateId =
  | "hero_cover"
  | "pointers_grid"
  | "process_flow"
  | "split_spotlight"
  | "stat_impact"
  | "myth_vs_fact"
  | "timeline_story"
  | "interactive_poll"
  | "scenario_quiz"
  | "cheat_sheet"
  | "chart_visual"
  | "text_image_split"
  | "cards_group";

/** Minimal semantic evidence event emitted by any adaptive template block. */
export interface TemplateEvidenceEvent {
  eventId: string;
  attemptId: string;
  blockId: string;
  templateId: AdaptiveTemplateId;
  templateVersion: string;
  stage: EvidenceStage;
  timestamp: string;
  privacyScope: EvidencePrivacyScope;
  progressAnchor?: string;
  payload?: Record<string, unknown>;
}

// =============================================================================
// Phase 1 Structured Payloads
// =============================================================================

/** 01 — Playable Narrated Lesson */
export interface NarratedSegment {
  id: string;
  chapterTitle: string;
  startSec: number;
  endSec: number;
  caption: string;
  script: string;
  imageUrl?: string;
  imageAlt: string;
  imageAttribution?: string;
  imageLicense?: string;
  imageLicenseUrl?: string;
  keyPoint?: string;
  /** Optional interactive checkpoint triggered at end of this segment */
  checkpoint?: {
    id: string;
    prompt: string;
    options: { id: string; label: string; isCorrect: boolean; feedback: string }[];
  };
}

export interface PlayableNarratedLessonData {
  title: string;
  subtitle?: string;
  audioUrl?: string | null;
  totalDurationSec: number;
  language?: string;
  isIllustrativeMedia?: boolean;
  segments: NarratedSegment[];
}

/** 06 — Explorer Map */
export interface MapPin {
  id: string;
  label: string;
  region: string;
  layerId: string;
  /** Percentage coordinates (0-100) on the calibrated map surface */
  x: number;
  y: number;
  summary: string;
  facts: string[];
  coordinatesLabel?: string;
  elevationOrMetric?: string;
  imageUrl?: string;
  imageAlt?: string;
  imageAttribution?: string;
}

export interface MapLayer {
  id: string;
  label: string;
  description?: string;
}

export interface ExplorerMapData {
  title: string;
  subtitle?: string;
  regionLabel: string;
  /** Optional verified licensed map image URL; falls back to calibrated Peebee vector map */
  mapImageUrl?: string;
  mapImageAlt?: string;
  mapAttribution?: string;
  isIllustrativeMap?: boolean;
  layers: MapLayer[];
  pins: MapPin[];
  explorationPrompt?: string;
}

/** 22 — Variable Explorer (deterministic, bounded formula presets — no arbitrary JS) */
export type SafeFormulaPreset =
  | "ohms_law"
  | "linear_slope"
  | "projectile_range"
  | "compound_growth";

export interface VariableParameter {
  id: string;
  label: string;
  symbol: string;
  unit: string;
  min: number;
  max: number;
  step: number;
  defaultValue: number;
  description?: string;
}

export interface VariableExplorerData {
  title: string;
  subtitle?: string;
  formulaPreset: SafeFormulaPreset;
  formulaDisplay: string;
  formulaNotes: string;
  isIllustrativeModel: boolean;
  sourceLabel?: string;
  parameters: VariableParameter[];
  outputLabel: string;
  outputSymbol: string;
  outputUnit: string;
  secondaryOutputLabel?: string;
  secondaryOutputSymbol?: string;
  secondaryOutputUnit?: string;
  xAxisParamId: string;
  guidedChallenge?: {
    prompt: string;
    targetDescription: string;
    hint: string;
  };
}

/** 31 — Branching Scenario */
export interface ScenarioMetric {
  id: string;
  label: string;
  initial: number;
  min: number;
  max: number;
}

export interface ScenarioChoice {
  id: string;
  label: string;
  detail?: string;
  nextNodeId: string;
  consequence: string;
  quality: "optimal" | "acceptable" | "risky";
  metricDeltas?: Record<string, number>;
}

export interface ScenarioNode {
  id: string;
  title: string;
  situation: string;
  roleCue?: string;
  evidenceNote?: string;
  isEnding?: boolean;
  endingSummary?: string;
  endingTone?: "strong" | "mixed" | "needs_review";
  choices?: ScenarioChoice[];
}

export interface BranchingScenarioData {
  title: string;
  subtitle?: string;
  roleLabel: string;
  startNodeId: string;
  metrics?: ScenarioMetric[];
  nodes: ScenarioNode[];
}

/** Dynamic Quiz Engine (Shared across Assess templates & inline checks — 16+ formats) */
export type DynamicQuestionType =
  | "single"
  | "multiple"
  | "true_false"
  | "image_choice"
  | "matching"
  | "classification"
  | "ordering"
  | "fill_blank"
  | "short_answer"
  | "numerical"
  | "diagram_label"
  | "evidence_interpretation"
  | "multi_step"
  | "scenario_priority"
  | "extended_response"
  | "spoken_performance"
  | "practical_portfolio";

export interface DynamicQuizQuestion {
  id: string;
  type: DynamicQuestionType;
  prompt: string;
  stimulus?: string;
  points: number;
  hint?: string;
  explanation?: string;
  /** single, multiple, ordering, scenario_priority, evidence_interpretation */
  options?: string[];
  correctIndex?: number;
  correctIndexes?: number[];
  /** image_choice */
  imageOptions?: { id: string; label: string; imageUrl?: string; alt: string }[];
  /** true_false */
  answerBool?: boolean;
  /** fill_blank, short_answer */
  accepted?: string[];
  allowDictation?: boolean;
  /** matching */
  pairs?: { left: string; right: string }[];
  /** classification */
  categories?: string[];
  itemsToClassify?: { id: string; label: string; correctCategory: string }[];
  /** diagram_label */
  diagramTargets?: { id: string; label: string; accepted: string[] }[];
  /** multi_step */
  stepPrompts?: { id: string; prompt: string; accepted: string[] }[];
  /** numerical */
  numericAnswer?: number;
  numericTolerance?: number;
  unit?: string;
  /** extended_response, spoken_performance, practical_portfolio */
  minWords?: number;
  maxWords?: number;
  rubricCriteria?: string[];
  requiresConsent?: boolean;
  /** Image slots (e.g. "stimulus", or an imageOptions id): shown as real image areas, placeholders until a URL exists. */
  images?: Record<string, QuizImageSlot>;
}

export interface QuizImageSlot {
  kind: "image";
  source: "ai_generated" | "sourced";
  aspectRatio: string;
  alt: string;
  prompt?: string;
  searchQuery?: string;
  licenceNote?: string;
  url?: string;
}

export type DynamicQuizAnswer =
  | number
  | number[]
  | boolean
  | string
  | Record<string, string>
  | { value: string; unit?: string }
  | { text: string; consented: boolean }
  | null
  | undefined;

export interface ServerQuizResult {
  earned: number;
  total: number;
  scorePercent: number;
  passed: boolean;
  serverGradedAt: string;
  policyVersion: string;
  results?: Record<string, { correct: boolean; explanation?: string }>;
}

export interface DynamicQuizData {
  id: string;
  title: string;
  subtitle?: string;
  mode: "practice" | "diagnostic" | "formal";
  policyVersion: string;
  passingScorePercent: number;
  timeLimitMinutes?: number;
  /** Authoritative ISO deadline from server for formal timed exams */
  serverExpiresAt?: string;
  allowHints?: boolean;
  allowRetry?: boolean;
  showImmediateFeedback?: boolean;
  isPracticeSandbox?: boolean;
  questions: DynamicQuizQuestion[];
}
