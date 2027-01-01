"use client";

import React, { useRef } from "react";
import type { AdaptiveTemplateId, TemplateEvidenceEvent } from "./types.js";
import { PlayableNarratedLesson } from "./PlayableNarratedLesson.js";
import { ExplorerMap } from "./ExplorerMap.js";
import { VariableExplorer } from "./VariableExplorer.js";
import { BranchingScenario } from "./BranchingScenario.js";
import { DynamicQuizPlayer } from "./DynamicQuizPlayer.js";
import { ImageSlot, LessonRoomStyles, TemplateImagesProvider, useAutoFeatureSection, useTemplateImages, type TemplateImageSlotSpec } from "./lesson-room.js";
import { TEMPLATE_LAYOUT } from "./generated/template-layout.js";
import {
  FaqDrawer,
  LocalGlossary,
  MoneyCalculator,
  MythBuster,
  ReflectionJournal,
  SafetyProcedure,
  StoryPanels,
  TipsAndMistakes,
} from "./families/ExtendedTemplates.js";
import {
  FIXTURE_41_MYTHS,
  FIXTURE_42_SAFETY,
  FIXTURE_43_GLOSSARY,
  FIXTURE_44_FAQ,
  FIXTURE_45_TIPS,
  FIXTURE_46_MONEY,
  FIXTURE_47_JOURNAL,
  FIXTURE_48_STORY,
} from "./generated/extended-fixtures.js";
import {
  COLD_CHAIN_SCENARIO_FIXTURE,
  DYNAMIC_QUIZ_FORMAL_FIXTURE,
  DYNAMIC_QUIZ_PRACTICE_FIXTURE,
  NARRATED_NAPOLEON_FIXTURE,
  OHMS_LAW_FIXTURE,
  UGANDA_MAP_FIXTURE,
} from "./fixtures.js";
import {
  IllustratedExplainer,
  InteractiveTextbook,
  KnowledgeCards,
  LessonRecap,
} from "./families/GeneralTemplates.js";
import {
  DiscoveryGrid,
  HotspotScene,
  PictureDetective,
  VirtualMuseum,
} from "./families/DiscoverTemplates.js";
import {
  ConnectedProcessFlow,
  InteractiveTimeline,
  LayeredDiagram,
  MindMapExplorer,
  WorkedExample,
} from "./families/UnderstandTemplates.js";
import {
  BeforeAfterSlider,
  ComparisonMatrix,
  RankingLadder,
  SideBySideComparison,
  VennBuilder,
} from "./families/CompareTemplates.js";
import {
  MeasurementLab,
  PredictAndReveal,
  VirtualExperimentNotebook,
  VirtualManipulatives,
} from "./families/ExperimentTemplates.js";
import {
  MatchingBoard,
  PracticeSheet,
  SequenceBuilder,
  SortingBaskets,
  TraceAndDraw,
} from "./families/PracticeTemplates.js";
import {
  CaseStudyInvestigation,
  GuidedProject,
  PracticalWorkshop,
  RolePlayDialogue,
} from "./families/ApplyTemplates.js";
import {
  PortfolioAssessment,
  PracticalAssessment,
} from "./families/AssessTemplates.js";
import {
  FIXTURE_02_TEXTBOOK,
  FIXTURE_03_EXPLAINER,
  FIXTURE_04_CARDS,
  FIXTURE_05_RECAP,
  FIXTURE_07_HOTSPOT,
  FIXTURE_08_MUSEUM,
  FIXTURE_09_DETECTIVE,
  FIXTURE_10_GRID,
  FIXTURE_11_TIMELINE,
  FIXTURE_12_PROCESS,
  FIXTURE_13_MINDMAP,
  FIXTURE_14_LAYERED,
  FIXTURE_15_WORKED,
  FIXTURE_16_COMPARE,
  FIXTURE_17_SLIDER,
  FIXTURE_18_MATRIX,
  FIXTURE_19_VENN,
  FIXTURE_20_LADDER,
  FIXTURE_21_PREDICT,
  FIXTURE_23_MANIPULATIVES,
  FIXTURE_24_MEASUREMENT,
  FIXTURE_25_NOTEBOOK,
  FIXTURE_26_MATCHING,
  FIXTURE_27_SORTING,
  FIXTURE_28_TRACE,
  FIXTURE_29_SEQUENCE,
  FIXTURE_30_SHEET,
  FIXTURE_32_CASE,
  FIXTURE_33_ROLEPLAY,
  FIXTURE_34_WORKSHOP,
  FIXTURE_35_PROJECT,
  FIXTURE_39_PRACTICAL,
  FIXTURE_40_PORTFOLIO,
} from "./families/catalogue-fixtures.js";

export interface AdaptiveTemplateRendererProps {
  templateId: AdaptiveTemplateId;
  payload?: unknown;
  blockId?: string;
  onEvidence?: (event: TemplateEvidenceEvent) => void;
}

/**
 * Renders any of the 40 catalogued adaptive templates using either a provided
 * structured payload or its verified curriculum preview fixture.
 */
function renderTemplateBody(
  templateId: AdaptiveTemplateId,
  payload: unknown,
  id: string,
  onEvidence?: (event: TemplateEvidenceEvent) => void,
): React.ReactElement | null {
  switch (templateId) {
    // Family A — General
    case "playable_narrated_lesson":
      return <PlayableNarratedLesson data={(payload as any) ?? NARRATED_NAPOLEON_FIXTURE} blockId={id} onEvidence={onEvidence} />;
    case "interactive_textbook":
      return <InteractiveTextbook data={(payload as any) ?? FIXTURE_02_TEXTBOOK} blockId={id} onEvidence={onEvidence} />;
    case "illustrated_explainer":
      return <IllustratedExplainer data={(payload as any) ?? FIXTURE_03_EXPLAINER} blockId={id} onEvidence={onEvidence} />;
    case "knowledge_cards":
      return <KnowledgeCards data={(payload as any) ?? FIXTURE_04_CARDS} blockId={id} onEvidence={onEvidence} />;
    case "lesson_recap":
      return <LessonRecap data={(payload as any) ?? FIXTURE_05_RECAP} blockId={id} onEvidence={onEvidence} />;

    // Family B — Discover
    case "explorer_map":
      return <ExplorerMap data={(payload as any) ?? UGANDA_MAP_FIXTURE} blockId={id} onEvidence={onEvidence} />;
    case "hotspot_scene":
      return <HotspotScene data={(payload as any) ?? FIXTURE_07_HOTSPOT} blockId={id} onEvidence={onEvidence} />;
    case "virtual_museum":
      return <VirtualMuseum data={(payload as any) ?? FIXTURE_08_MUSEUM} blockId={id} onEvidence={onEvidence} />;
    case "picture_detective":
      return <PictureDetective data={(payload as any) ?? FIXTURE_09_DETECTIVE} blockId={id} onEvidence={onEvidence} />;
    case "discovery_grid":
      return <DiscoveryGrid data={(payload as any) ?? FIXTURE_10_GRID} blockId={id} onEvidence={onEvidence} />;

    // Family C — Understand
    case "interactive_timeline":
      return <InteractiveTimeline data={(payload as any) ?? FIXTURE_11_TIMELINE} blockId={id} onEvidence={onEvidence} />;
    case "connected_process_flow":
      return <ConnectedProcessFlow data={(payload as any) ?? FIXTURE_12_PROCESS} blockId={id} onEvidence={onEvidence} />;
    case "mind_map_explorer":
      return <MindMapExplorer data={(payload as any) ?? FIXTURE_13_MINDMAP} blockId={id} onEvidence={onEvidence} />;
    case "layered_diagram":
      return <LayeredDiagram data={(payload as any) ?? FIXTURE_14_LAYERED} blockId={id} onEvidence={onEvidence} />;
    case "worked_example":
      return <WorkedExample data={(payload as any) ?? FIXTURE_15_WORKED} blockId={id} onEvidence={onEvidence} />;

    // Family D — Compare
    case "side_by_side_comparison":
      return <SideBySideComparison data={(payload as any) ?? FIXTURE_16_COMPARE} blockId={id} onEvidence={onEvidence} />;
    case "before_after_slider":
      return <BeforeAfterSlider data={(payload as any) ?? FIXTURE_17_SLIDER} blockId={id} onEvidence={onEvidence} />;
    case "comparison_matrix":
      return <ComparisonMatrix data={(payload as any) ?? FIXTURE_18_MATRIX} blockId={id} onEvidence={onEvidence} />;
    case "venn_builder":
      return <VennBuilder data={(payload as any) ?? FIXTURE_19_VENN} blockId={id} onEvidence={onEvidence} />;
    case "ranking_ladder":
      return <RankingLadder data={(payload as any) ?? FIXTURE_20_LADDER} blockId={id} onEvidence={onEvidence} />;

    // Family E — Experiment
    case "predict_and_reveal":
      return <PredictAndReveal data={(payload as any) ?? FIXTURE_21_PREDICT} blockId={id} onEvidence={onEvidence} />;
    case "variable_explorer":
      return <VariableExplorer data={(payload as any) ?? OHMS_LAW_FIXTURE} blockId={id} onEvidence={onEvidence} />;
    case "virtual_manipulatives":
      return <VirtualManipulatives data={(payload as any) ?? FIXTURE_23_MANIPULATIVES} blockId={id} onEvidence={onEvidence} />;
    case "measurement_lab":
      return <MeasurementLab data={(payload as any) ?? FIXTURE_24_MEASUREMENT} blockId={id} onEvidence={onEvidence} />;
    case "virtual_experiment_notebook":
      return <VirtualExperimentNotebook data={(payload as any) ?? FIXTURE_25_NOTEBOOK} blockId={id} onEvidence={onEvidence} />;

    // Family F — Practice
    case "matching_board":
      return <MatchingBoard data={(payload as any) ?? FIXTURE_26_MATCHING} blockId={id} onEvidence={onEvidence} />;
    case "sorting_baskets":
      return <SortingBaskets data={(payload as any) ?? FIXTURE_27_SORTING} blockId={id} onEvidence={onEvidence} />;
    case "trace_and_draw":
      return <TraceAndDraw data={(payload as any) ?? FIXTURE_28_TRACE} blockId={id} onEvidence={onEvidence} />;
    case "sequence_builder":
      return <SequenceBuilder data={(payload as any) ?? FIXTURE_29_SEQUENCE} blockId={id} onEvidence={onEvidence} />;
    case "practice_sheet":
      return <PracticeSheet data={(payload as any) ?? FIXTURE_30_SHEET} blockId={id} onEvidence={onEvidence} />;

    // Family G — Apply
    case "branching_scenario":
      return <BranchingScenario data={(payload as any) ?? COLD_CHAIN_SCENARIO_FIXTURE} blockId={id} onEvidence={onEvidence} />;
    case "case_study_investigation":
      return <CaseStudyInvestigation data={(payload as any) ?? FIXTURE_32_CASE} blockId={id} onEvidence={onEvidence} />;
    case "role_play_dialogue":
      return <RolePlayDialogue data={(payload as any) ?? FIXTURE_33_ROLEPLAY} blockId={id} onEvidence={onEvidence} />;
    case "practical_workshop":
      return <PracticalWorkshop data={(payload as any) ?? FIXTURE_34_WORKSHOP} blockId={id} onEvidence={onEvidence} />;
    case "guided_project":
      return <GuidedProject data={(payload as any) ?? FIXTURE_35_PROJECT} blockId={id} onEvidence={onEvidence} />;

    // Family H — Assess
    case "quick_knowledge_check":
      return <DynamicQuizPlayer key={`${id}-practice`} data={(payload as any) ?? DYNAMIC_QUIZ_PRACTICE_FIXTURE} blockId={id} onEvidence={onEvidence} />;
    case "diagnostic_check":
      return (
        <DynamicQuizPlayer
          key={`${id}-diag`}
          data={
            (payload as any) ?? {
              ...DYNAMIC_QUIZ_PRACTICE_FIXTURE,
              id: "quiz-diagnostic-preview",
              title: "S4 Physics Diagnostic Check",
              mode: "diagnostic",
            }
          }
          blockId={id}
          onEvidence={onEvidence}
        />
      );
    case "exam_simulator":
      return <DynamicQuizPlayer key={`${id}-formal`} data={(payload as any) ?? DYNAMIC_QUIZ_FORMAL_FIXTURE} blockId={id} onEvidence={onEvidence} />;
    case "practical_assessment":
      return <PracticalAssessment data={(payload as any) ?? FIXTURE_39_PRACTICAL} blockId={id} onEvidence={onEvidence} />;
    case "portfolio_assessment":
      return <PortfolioAssessment data={(payload as any) ?? FIXTURE_40_PORTFOLIO} blockId={id} onEvidence={onEvidence} />;

    // Template pack (41-48)
    case "myth_buster":
      return <MythBuster data={(payload as any) ?? FIXTURE_41_MYTHS} blockId={id} onEvidence={onEvidence} />;
    case "safety_procedure":
      return <SafetyProcedure data={(payload as any) ?? FIXTURE_42_SAFETY} blockId={id} onEvidence={onEvidence} />;
    case "local_glossary":
      return <LocalGlossary data={(payload as any) ?? FIXTURE_43_GLOSSARY} blockId={id} onEvidence={onEvidence} />;
    case "faq_drawer":
      return <FaqDrawer data={(payload as any) ?? FIXTURE_44_FAQ} blockId={id} onEvidence={onEvidence} />;
    case "tips_and_mistakes":
      return <TipsAndMistakes data={(payload as any) ?? FIXTURE_45_TIPS} blockId={id} onEvidence={onEvidence} />;
    case "money_calculator":
      return <MoneyCalculator data={(payload as any) ?? FIXTURE_46_MONEY} blockId={id} onEvidence={onEvidence} />;
    case "reflection_journal":
      return <ReflectionJournal data={(payload as any) ?? FIXTURE_47_JOURNAL} blockId={id} onEvidence={onEvidence} />;
    case "story_panels":
      return <StoryPanels data={(payload as any) ?? FIXTURE_48_STORY} blockId={id} onEvidence={onEvidence} />;
  }
  return null;
}

/** Templates whose renderer places its own images (no generic image row above them). */
const SELF_IMAGED = new Set<string>(["playable_narrated_lesson", "explorer_map", "safety_procedure", "story_panels"]);

function TemplateImageRow({ specs }: { specs: TemplateImageSlotSpec[] }) {
  const { images } = useTemplateImages();
  if (!specs.length) return null;
  if (specs.length === 1) {
    const sp = specs[0];
    return <ImageSlot slot={images[sp.key] ?? { ...sp, kind: "image" }} className="mb-4" />;
  }
  return (
    <div className="lr-snap mb-4" aria-label="Lesson images">
      {specs.map((sp) => (
        <div key={sp.key} className="min-w-0">
          <ImageSlot slot={images[sp.key] ?? { ...sp, kind: "image" }} />
        </div>
      ))}
    </div>
  );
}

/**
 * Renders any catalogued adaptive template (40 + the 8-template pack) using either a provided
 * structured payload or its verified preview fixture, inside the lesson room frame:
 * image slots become real image areas, and templates flagged featureSection get ONE contrasting section.
 */
export const AdaptiveTemplateRenderer: React.FC<AdaptiveTemplateRendererProps> = ({ templateId, payload, blockId, onEvidence }) => {
  const id = blockId ?? ("block-" + templateId);
  const meta = TEMPLATE_LAYOUT[templateId] ?? { featureSection: false, imageSlots: [] };
  const ref = useRef<HTMLDivElement | null>(null);
  useAutoFeatureSection(ref, meta.featureSection, templateId + ":" + id);
  const body = renderTemplateBody(templateId, payload, id, onEvidence);
  return (
    <TemplateImagesProvider payload={payload} specs={meta.imageSlots}>
      <div ref={ref} className="lr-template" data-template-id={templateId} data-feature-section={meta.featureSection ? "on" : "off"}>
        <LessonRoomStyles />
        {!SELF_IMAGED.has(templateId) ? <TemplateImageRow specs={meta.imageSlots} /> : null}
        {body}
      </div>
    </TemplateImagesProvider>
  );
};
