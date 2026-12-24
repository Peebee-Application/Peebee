"use client";

import React, { useEffect, useRef, useState } from 'react';
import { Select } from '../Select';
import {
  AlertTriangle,
  Crosshair,
  Image as ImageIcon,
  Layers,
  Link2,
  Loader2,
  MapPin,
  Plus,
  Search,
  Sparkles,
  Trash2,
  Upload,
  Volume2,
  Wand2,
  X,
} from 'lucide-react';
import type {
  CourseSlideV2,
  IconPack,
  IconRef,
  InspectorTab,
  MediaAsset,
  SelectedElementTarget,
  SlideTemplate,
  SlideTheme,
} from '../ai/providers.js';
import { getSlideCharWarnings } from './grading.js';
import { ICON_CATALOG, resolveIconFromKeywords, UnifiedIcon } from './UnifiedIcon.js';
import { friendlyErrorMessage } from '../api-client.js';
import type { learnStudioMethods } from '../learn-studio-client.js';

import {LearnVisualImage,useLearnVisualDisplayUrl} from "./visual-display.js";

type LearnStudioApi = ReturnType<typeof learnStudioMethods>;
const errorMessage = friendlyErrorMessage;

interface StudioInspectorProps {
  courseId:string;
  draftRevision?:number;
  api: LearnStudioApi;
  slide: CourseSlideV2;
  activeTab: InspectorTab;
  onChangeTab: (tab: InspectorTab) => void;
  selectedTarget: SelectedElementTarget;
  onSelectTarget: (target: SelectedElementTarget) => void;
  bindingCueId: string | null;
  onSetBindingCueId: (cueId: string | null) => void;
  onUpdateSlide: (updater: (prev: CourseSlideV2) => CourseSlideV2) => void;
  onPreviewCueAudio: (cueId: string) => void;
  onCloseMobile?: () => void;
}

const TEMPLATE_OPTIONS: Array<{ id: SlideTemplate; name: string; hint: string }> = [
  { id: 'hero_cover', name: 'Hero Cover', hint: 'Framed photo + overlay' },
  { id: 'pointers_grid', name: 'Pointers Grid', hint: '3–4 synced outcome cards' },
  { id: 'process_flow', name: 'Process Flow', hint: 'Connected step sequence' },
  { id: 'split_spotlight', name: 'Split Spotlight', hint: 'Photo + hotspot pins' },
  { id: 'stat_impact', name: 'Stat Impact', hint: 'Animated KPI highlight' },
  { id: 'myth_vs_fact', name: 'Myth vs Fact', hint: '2-column contrast strips' },
  { id: 'timeline_story', name: 'Timeline Story', hint: 'Milestones + decision' },
  { id: 'interactive_poll', name: 'Interactive Poll', hint: 'Live tap distribution' },
  { id: 'scenario_quiz', name: 'Scenario Quiz', hint: 'Graded remediation check' },
  { id: 'cheat_sheet', name: 'Cheat Sheet', hint: 'Checklist + sources' },
];

const THEME_OPTIONS: Array<{ id: SlideTheme; label: string; dot: string }> = [
  { id: 'emerald', label: 'Emerald', dot: 'bg-emerald-500' },
  { id: 'sky', label: 'Sky', dot: 'bg-sky-500' },
  { id: 'amber', label: 'Amber', dot: 'bg-amber-500' },
  { id: 'rose', label: 'Rose', dot: 'bg-rose-500' },
  { id: 'indigo', label: 'Indigo', dot: 'bg-indigo-500' },
  { id: 'daylight', label: 'Daylight', dot: 'bg-amber-200 border border-stone-400' },
];

const AI_STYLE_CHIPS = [
  'Medical Illustration',
  'Flat Educational Vector',
  'Realistic Photo',
  'East African Setting',
] as const;

interface SearchMediaItem {
  id: string;
  url: string;
  thumbUrl: string;
  alt: string;
  sourceProvider: 'wikimedia' | 'openverse' | 'pexels' | 'unsplash' | 'met-open-access';
  photographer: string;
  license: string;
  licenseUrl: string;
  attribution: string;
}

interface GeneratedCandidate {
  id: string;
  url: string;
  thumbUrl: string;
  alt: string;
  sourceProvider: 'wikimedia' | 'flux-schnell' | 'met-open-access';
  licenseUrl?:string;
  attribution: string;
  label: string;
}

export const StudioInspector: React.FC<StudioInspectorProps> = ({
  api,
  slide,
  courseId,
  draftRevision,
  activeTab,
  onChangeTab,
  selectedTarget,
  onSelectTarget,
  bindingCueId,
  onSetBindingCueId,
  onUpdateSlide,
  onPreviewCueAudio,
  onCloseMobile,
}) => {
  const selectedVisual=useLearnVisualDisplayUrl(slide.media?.url,api,courseId,slide.lessonId);
  const charWarnings = getSlideCharWarnings(slide);
  const getCopy=(s:CourseSlideV2)=>({title:s.title,subtitle:s.subtitle??"",items:(s.items??[]).map(i=>({id:i.id,title:i.title,subtitle:i.subtitle??""}))});
  const [rewriteMode,setRewriteMode]=useState<"clarify"|"shorten"|"make_practical">("clarify");
  const [rewriteConsent,setRewriteConsent]=useState(false);
  const [rewriting,setRewriting]=useState(false);
  const [rewriteError,setRewriteError]=useState<string|null>(null);
  const [rewritePreview,setRewritePreview]=useState<{blockId:string;revision:number;original:string;proposal:ReturnType<typeof getCopy>}|null>(null);
  const latestSlide=useRef(slide);latestSlide.current=slide;
  const latestRevision=useRef(draftRevision);latestRevision.current=draftRevision;
  const canRewrite=!!slide.lessonId&&!!draftRevision&&!slide.quiz&&!slide.poll&&!slide.decision&&!slide.chart&&!slide.checklist;
  const requestRewrite=async()=>{
    if(!canRewrite||!slide.lessonId||!draftRevision||!rewriteConsent||rewriting)return;
    const copy=getCopy(slide),blockId=slide.id,revision=draftRevision,original=JSON.stringify(copy);
    setRewriting(true);setRewritePreview(null);setRewriteError(null);
    try{
      const response=await api.learnStudioRewriteBlock(courseId,slide.lessonId,{revision,blockId,copy,instruction:rewriteMode,confirmEducationalText:true});
      if(latestSlide.current.id!==blockId||latestRevision.current!==revision||JSON.stringify(getCopy(latestSlide.current))!==original)return;
      if(response.blockId===blockId&&response.revision===revision)setRewritePreview({blockId,revision,original,proposal:response.proposal});
    }catch(err){setRewriteError(errorMessage(err));}finally{setRewriting(false);}
  };
  const applyRewrite=()=>{
    if(!rewritePreview)return;
    const {blockId,revision,original,proposal}=rewritePreview;
    if(latestSlide.current.id!==blockId||latestRevision.current!==revision||JSON.stringify(getCopy(latestSlide.current))!==original){
      setRewriteError("The block has changed. Request a new proposal.");setRewritePreview(null);return;
    }
    onUpdateSlide(prev=>prev.id!==blockId||JSON.stringify(getCopy(prev))!==original?prev:({...prev,
      title:proposal.title,subtitle:proposal.subtitle,
      items:prev.items?.map((item,i)=>({...item,title:proposal.items[i]?.title??item.title,subtitle:proposal.items[i]?.subtitle??item.subtitle})),
    }));
    setRewritePreview(null);setRewriteConsent(false);
    setRewriteError("Applied to this private draft only. Review narration and sources before publication.");
  };
  useEffect(()=>{setRewritePreview(null);setRewriteConsent(false);setRewriteError(null);},[slide.id,draftRevision]);

  // Auto-condense AI state
  const [condensing, setCondensing] = useState(false);
  const [condenseNote, setCondenseNote] = useState<string | null>(null);

  // Media drawer subtabs & states
  const [mediaSubtab, setMediaSubtab] = useState<'search' | 'ai' | 'upload'>('search');
  const [searchQuery, setSearchQuery] = useState(slide.defaultSearchQuery || slide.title);
  const [searchProvider, setSearchProvider] = useState<'all' | 'wikimedia' | 'met-open-access'>('all');
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [searchResults, setSearchResults] = useState<SearchMediaItem[]>([]);
  const [placingHotspot, setPlacingHotspot] = useState(false);

  // AI media generation states
  const [aiPrompt, setAiPrompt] = useState(
    slide.media?.alt || `Educational illustration for: ${slide.title}`
  );
  const [aiStyle, setAiStyle] = useState<string>('Medical Illustration');
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiCandidates, setAiCandidates] = useState<GeneratedCandidate[]>([]);

  // Upload state
  const [uploadStatus, setUploadStatus] = useState<string | null>(null);
  const [uploadRights,setUploadRights]=useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Icon picker state
  const [iconQuery, setIconQuery] = useState('');
  const [iconPackFilter, setIconPackFilter] = useState<'all' | IconPack>('all');
  const [iconTargetIdx, setIconTargetIdx] = useState(0);
  const [matchingIcons, setMatchingIcons] = useState(false);

  useEffect(() => {
    setSearchQuery(slide.defaultSearchQuery || slide.title);
    setAiPrompt(slide.media?.alt || `Educational illustration for: ${slide.title}`);
    setCondenseNote(null);
    setUploadRights(false);
    setAiCandidates([]);
    setPlacingHotspot(false);
  }, [slide.id]);

  useEffect(() => {
    if (selectedTarget.kind === 'item' && typeof selectedTarget.index === 'number') {
      setIconTargetIdx(selectedTarget.index);
    }
  }, [selectedTarget]);

  const handleAutoCondense = async () => {
    setCondensing(true);
    setCondenseNote(null);
    try {
      const data = await api.learnStudioCondenseSlide({
        title: slide.title,
        subtitle: slide.subtitle,
        items: slide.items ?? [],
        audioScript: slide.audioScript,
        captions: slide.captions,
      });

      onUpdateSlide((prev) => ({
        ...prev,
        title: typeof data.title === 'string' && data.title ? data.title : prev.title,
        subtitle: typeof data.subtitle === 'string' ? data.subtitle : prev.subtitle,
        audioScript:
          typeof data.audioScript === 'string' && data.audioScript
            ? data.audioScript
            : prev.audioScript,
        captions: data.captions?.length ? data.captions : prev.captions,
        items: prev.items?.map((item, idx) => ({
          ...item,
          title: data.items?.[idx]?.title || item.title,
          subtitle: data.items?.[idx]?.subtitle || item.subtitle,
        })),
      }));
      setCondenseNote('Condensed visual text and preserved extra detail in narration script.');
    } catch (err) {
      setCondenseNote(errorMessage(err));
    } finally {
      setCondensing(false);
    }
  };

  const runMediaSearch = async (overrideQuery?: string) => {
    const q = (overrideQuery ?? searchQuery).trim();
    if (!q) return;
    setSearchLoading(true);
    setSearchError(null);
    try {
      const data = await api.learnStudioMediaSearch(q, searchProvider);
      setSearchResults(data.results || []);
      if ((data.results || []).length === 0) {
        setSearchError('No open-license photos found for that term. Try simpler keywords like "mosquito net" or "clinic".');
      }
    } catch (err) {
      setSearchError(errorMessage(err));
      setSearchResults([]);
    } finally {
      setSearchLoading(false);
    }
  };

  const applyMediaAsset = (asset: MediaAsset) => {
    onUpdateSlide((prev) => ({
      ...prev,
      media: {
        ...asset,
        focalPoint: asset.focalPoint ?? prev.media?.focalPoint ?? { x: 50, y: 50 },
        hotspots: prev.media?.hotspots ?? [],
      },
    }));
  };

  const handleGenerateAiVisual = async () => {
    const prompt = aiPrompt.trim();
    if (!prompt) return;
    setAiLoading(true);
    setAiError(null);
    try {
      const data = await api.learnStudioMediaGenerate({
        prompt,
        courseId,
        style: aiStyle,
        slideTag: slide.tag,
        count: 2,
      });
      if (!data.options?.length) setAiError('No eligible image found. Search open collections or upload an image you have rights to use.');
      setAiCandidates(
        (data.options || []).map((opt) => {
          const resolved = api.learnStudioMediaUrl(opt.url) || opt.url;
          return {
            id: opt.id,
            url: resolved,
            thumbUrl: resolved,
            alt: opt.alt,
            attribution: opt.attribution,
            sourceProvider: opt.sourceProvider,licenseUrl:opt.licenseUrl,
            label: opt.sourceProvider==='flux-schnell'?`${aiStyle} · AI illustration`:'Licensed collection image',
          };
        }),
      );
    } catch (err) {
      setAiError(errorMessage(err));
    } finally {
      setAiLoading(false);
    }
  };

  const handleLocalUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file=e.target.files?.[0];e.target.value="";
    if(!file)return;
    if(!uploadRights){setUploadStatus("Confirm your rights to distribute this image first.");return;}
    if(!["image/png","image/jpeg","image/webp"].includes(file.type)||file.size>9_000_000){setUploadStatus("Choose a PNG, JPEG or WebP file up to 9 MB.");return;}
    setUploadStatus("Preparing a low-data raster image…");
    const reader=new FileReader();
    reader.onerror=()=>setUploadStatus("Image could not be read.");
    reader.onload=()=>{
      const img=new window.Image();
      img.onerror=()=>setUploadStatus("The selected file is not a usable raster image.");
      img.onload=()=>{
        if(!img.width||!img.height||img.width*img.height>40_000_000){setUploadStatus("This image is too large to process safely.");return;}
        const canvas=document.createElement("canvas"),scale=Math.min(1,900/img.width,900/img.height);
        canvas.width=Math.max(1,Math.round(img.width*scale));canvas.height=Math.max(1,Math.round(img.height*scale));
        const ctx=canvas.getContext("2d");if(!ctx){setUploadStatus("Image preparation is unavailable.");return;}
        ctx.drawImage(img,0,0,canvas.width,canvas.height);
        let data=canvas.toDataURL("image/webp",0.8);
        if(data.length>500_000)data=canvas.toDataURL("image/webp",0.55);
        if(data.length>500_000){setUploadStatus("This image needs further compression. Use a smaller raster.");return;}
        applyMediaAsset({kind:"upload",url:data,alt:"Creator-provided illustration",sourceProvider:"studio-curated",attribution:"Creator-provided image — rights confirmed",rightsConfirmed:true});
        setUploadStatus(`Optimized image applied (${canvas.width}×${canvas.height}). Save the working draft.`);
      };
      img.src=String(reader.result);
    };reader.readAsDataURL(file);
  };

  const handleFocalOrHotspotClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!slide.media) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = Math.round(((e.clientX - rect.left) / rect.width) * 100);
    const y = Math.round(((e.clientY - rect.top) / rect.height) * 100);

    if (placingHotspot) {
      const existing = slide.media.hotspots ?? [];
      if (existing.length >= 3) {
        setPlacingHotspot(false);
        return;
      }
      const nextNum = existing.length + 1;
      onUpdateSlide((prev) => ({
        ...prev,
        media: prev.media
          ? {
              ...prev.media,
              hotspots: [
                ...(prev.media.hotspots ?? []),
                {
                  id: `hs-${Date.now()}`,
                  x: Math.max(8, Math.min(92, x)),
                  y: Math.max(8, Math.min(92, y)),
                  label: `Detail Pin ${nextNum}`,
                  detail: 'Tap to inspect this key area on the diagram.',
                },
              ],
            }
          : prev.media,
      }));
      setPlacingHotspot(false);
    } else {
      onUpdateSlide((prev) => ({
        ...prev,
        media: prev.media
          ? { ...prev.media, focalPoint: { x: Math.max(0, Math.min(100, x)), y: Math.max(0, Math.min(100, y)) } }
          : prev.media,
      }));
    }
  };

  const handleAutoMatchIcons = async () => {
    if (!slide.items || slide.items.length === 0) return;
    setMatchingIcons(true);
    onUpdateSlide((prev) => ({
      ...prev,
      items: prev.items?.map((item) => ({
        ...item,
        icon: resolveIconFromKeywords(`${item.title} ${item.subtitle ?? ''}`),
      })),
    }));
    setMatchingIcons(false);
  };

  const filteredIcons = ICON_CATALOG.filter((entry) => {
    if (iconPackFilter !== 'all' && entry.pack !== iconPackFilter) return false;
    const q = iconQuery.trim().toLowerCase();
    if (!q) return true;
    return (
      entry.label.toLowerCase().includes(q) ||
      entry.name.toLowerCase().includes(q) ||
      entry.keywords.some((kw) => kw.includes(q))
    );
  });

  const activeItems = slide.items ?? [];
  const selectedItemIdx =
    selectedTarget.kind === 'item' && typeof selectedTarget.index === 'number'
      ? Math.min(selectedTarget.index, Math.max(activeItems.length - 1, 0))
      : null;

  return (
    <div className="flex flex-col h-full bg-[#FAF8F2] dark:bg-[#171612] border-l border-[#E6E0D0] dark:border-[#2B271E] text-[#141310] dark:text-[#F7F5EE]">
      {/* Top Tabs */}
      <div className="px-3 pt-2.5 pb-2 border-b border-[#E6E0D0] dark:border-[#2B271E] shrink-0">
        <div className="flex items-center justify-between gap-2 mb-2">
          <span className="font-display text-xs font-bold">Edit Slide</span>
          {onCloseMobile && (
            <button
              type="button"
              aria-label="Close inspector"
              onClick={onCloseMobile}
              className="p-1 rounded-lg text-[#6B665B] hover:bg-black/5 dark:hover:bg-white/10"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
        <div className="grid grid-cols-4 gap-1 p-1 rounded-xl bg-[#EFEAE0] dark:bg-[#12110E]">
          {(
            [
              { id: 'layout', label: 'Layout', icon: Layers },
              { id: 'media', label: 'Media', icon: ImageIcon },
              { id: 'icons', label: 'Icons', icon: Sparkles },
              { id: 'sync', label: 'Sync', icon: Link2 },
            ] as const
          ).map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => onChangeTab(id)}
              className={`flex items-center justify-center gap-1 py-1.5 px-1.5 rounded-lg text-[11px] font-semibold transition-colors whitespace-nowrap ${
                activeTab === id
                  ? 'bg-[#C99D2B] text-[#141310] shadow-xs'
                  : 'text-[#6B665B] dark:text-[#9C9688] hover:text-[#141310] dark:hover:text-white'
              }`}
            >
              <Icon className="w-3.5 h-3.5 shrink-0" />
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Scrollable Inspector Body */}
      <div className="flex-1 overflow-y-auto studio-scroll p-3.5 space-y-4">
        {/* ================= TAB 1: LAYOUT & CONTENT ================= */}
        {activeTab === 'layout' && (
          <>
            {canRewrite&&<section className="space-y-2 rounded-xl border border-slate-200 dark:border-slate-700 p-3">
              <p className="text-xs font-semibold">Rewrite this block</p>
              <p className="text-[11px] text-slate-500">Only the selected headline and cards are sent to the approved model. Media, sources, narration and every other block stay unchanged.</p>
              <div className="flex flex-wrap gap-1.5" aria-label="Rewrite style">
                {(["clarify","shorten","make_practical"] as const).map(mode=><button type="button" key={mode} aria-pressed={rewriteMode===mode} onClick={()=>setRewriteMode(mode)} className={`rounded-lg px-2 py-1 text-xs border ${rewriteMode===mode?"border-gold font-semibold":"border-slate-300 dark:border-slate-700"}`}>{mode==="clarify"?"Explain clearly":mode==="shorten"?"Tighten":"Make practical"}</button>)}
              </div>
              <label className="flex items-start gap-2 text-xs"><input type="checkbox" checked={rewriteConsent} onChange={e=>setRewriteConsent(e.target.checked)}/>I confirm this text is educational and contains no personal or restricted information.</label>
              <button type="button" disabled={!rewriteConsent||rewriting} onClick={()=>void requestRewrite()} className="w-full rounded-lg border border-gold py-2 text-xs font-medium disabled:opacity-50">{rewriting?"Preparing proposal…":"Generate rewrite preview"}</button>
              {rewritePreview&&<div className="space-y-2 border-t border-slate-300 pt-2">
                <p className="text-xs font-semibold">Proposed text (not saved)</p>
                <p className="text-sm font-medium">{rewritePreview.proposal.title}</p>
                <p className="text-xs">{rewritePreview.proposal.subtitle}</p>
                {rewritePreview.proposal.items.map(item=><div key={item.id} className="text-xs"><strong>{item.title}</strong><p>{item.subtitle}</p></div>)}
                <p className="text-[11px] text-slate-500">Check the facts and narration before publishing.</p>
                <div className="flex gap-2"><button type="button" className="rounded-lg border border-gold px-3 py-1.5 text-xs font-semibold" onClick={applyRewrite}>Apply to block</button><button type="button" className="text-xs" onClick={()=>setRewritePreview(null)}>Discard</button></div>
              </div>}
              {rewriteError&&<p role="status" className="text-xs text-slate-500">{rewriteError}</p>}
            </section>}
            {/* Character Budget Guardrail Banner */}
            {charWarnings.hasAnyWarning && (
              <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 space-y-2">
                <div className="flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
                  <div className="text-xs leading-snug">
                    <div className="font-semibold text-amber-700 dark:text-amber-300">
                      Text Wall Guardrail Triggered
                    </div>
                    <p className="text-[11px] text-slate-600 dark:text-slate-300 mt-0.5">
                      Keep titles ≤ 55 chars and card copy ≤ 85 chars for crisp 100dvh mobile reading.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={condensing}
                  onClick={handleAutoCondense}
                  className="w-full inline-flex items-center justify-center gap-1.5 py-1.5 px-3 rounded-lg bg-amber-500 text-slate-950 text-xs font-semibold hover:bg-amber-400 transition-colors disabled:opacity-60"
                >
                  {condensing ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Wand2 className="w-3.5 h-3.5" />
                  )}
                  {condensing ? 'Condensing text…' : 'Condense text locally'}
                </button>
              </div>
            )}

            {condenseNote && (
              <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-[11px] text-emerald-700 dark:text-emerald-300">
                {condenseNote}
              </div>
            )}

            {/* 10-Template Live Swapper */}
            <div>
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-semibold">Swap Template</span>
                <span className="text-[11px] text-slate-500">Preserves text & sync</span>
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                {TEMPLATE_OPTIONS.map((tpl) => {
                  const active = slide.template === tpl.id;
                  return (
                    <button
                      key={tpl.id}
                      type="button"
                      onClick={() =>
                        onUpdateSlide((prev) => ({
                          ...prev,
                          template: tpl.id,
                        }))
                      }
                      className={`text-left rounded-lg border p-2 transition-colors ${
                        active
                          ? 'border-emerald-500 bg-emerald-500/10 text-emerald-800 dark:text-emerald-200'
                          : 'border-slate-200 dark:border-slate-800 hover:border-slate-400 dark:hover:border-slate-600'
                      }`}
                    >
                      <div className="text-[11px] font-semibold truncate">{tpl.name}</div>
                      <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                        {tpl.hint}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Theme Selector */}
            <div>
              <span className="text-xs font-semibold block mb-2">Slide Palette</span>
              <div className="grid grid-cols-3 gap-1.5">
                {THEME_OPTIONS.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => onUpdateSlide((prev) => ({ ...prev, theme: t.id }))}
                    className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-[11px] font-medium transition-colors ${
                      (slide.theme ?? 'emerald') === t.id
                        ? 'border-emerald-500 bg-emerald-500/10'
                        : 'border-slate-200 dark:border-slate-800 hover:border-slate-400'
                    }`}
                  >
                    <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${t.dot}`} />
                    <span className="truncate">{t.label}</span>
                  </button>
                ))}
              </div>
            </div>

            {/* Slide Copy Editor */}
            <div className="space-y-2.5 pt-2 border-t border-slate-200 dark:border-slate-800">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold">Slide Copy</span>
                <button
                  type="button"
                  disabled={condensing}
                  onClick={handleAutoCondense}
                  className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-600 dark:text-emerald-400 hover:underline disabled:opacity-50"
                >
                  <Wand2 className="w-3 h-3" />
                  Tighten text
                </button>
              </div>

              <div>
                <div className="flex items-center justify-between text-[11px] mb-1">
                  <label htmlFor="slide-title-input" className="text-slate-500">
                    Headline
                  </label>
                  <span
                    className={`font-mono-tabular ${
                      charWarnings.titleOver ? 'text-amber-500 font-semibold' : 'text-slate-400'
                    }`}
                  >
                    {slide.title.length}/55
                  </span>
                </div>
                <input
                  id="slide-title-input"
                  type="text"
                  value={slide.title}
                  onChange={(e) =>
                    onUpdateSlide((prev) => ({ ...prev, title: e.target.value }))
                  }
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2.5 py-1.5 text-xs focus:outline-none focus:border-emerald-500"
                />
              </div>

              <div>
                <div className="flex items-center justify-between text-[11px] mb-1">
                  <label htmlFor="slide-sub-input" className="text-slate-500">
                    Subtitle
                  </label>
                  <span
                    className={`font-mono-tabular ${
                      charWarnings.subtitleOver ? 'text-amber-500 font-semibold' : 'text-slate-400'
                    }`}
                  >
                    {(slide.subtitle ?? '').length}/95
                  </span>
                </div>
                <textarea
                  id="slide-sub-input"
                  rows={2}
                  value={slide.subtitle ?? ''}
                  onChange={(e) =>
                    onUpdateSlide((prev) => ({ ...prev, subtitle: e.target.value }))
                  }
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2.5 py-1.5 text-xs focus:outline-none focus:border-emerald-500 resize-none"
                />
              </div>

              {/* Selected Card Editor (if user clicked a card or slide has items) */}
              {activeItems.length > 0 && (
                <div className="space-y-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold">Card Items</span>
                    <div className="flex items-center gap-1">
                      {activeItems.map((it, idx) => (
                        <button
                          key={it.id}
                          type="button"
                          onClick={() => onSelectTarget({ kind: 'item', index: idx })}
                          className={`w-6 h-6 rounded text-[11px] font-mono-tabular font-semibold border ${
                            (selectedItemIdx ?? 0) === idx
                              ? 'border-emerald-500 bg-emerald-500/15 text-emerald-600 dark:text-emerald-300'
                              : 'border-slate-200 dark:border-slate-800 text-slate-500'
                          }`}
                        >
                          {idx + 1}
                        </button>
                      ))}
                    </div>
                  </div>

                  {(() => {
                    const idx = selectedItemIdx ?? 0;
                    const item = activeItems[idx];
                    if (!item) return null;
                    const over = (item.subtitle?.length ?? 0) > 85;
                    return (
                      <div className="space-y-2 rounded-xl border border-slate-200 dark:border-slate-800 p-2.5 bg-slate-50/70 dark:bg-slate-950/60">
                        <input
                          type="text"
                          value={item.title}
                          onChange={(e) =>
                            onUpdateSlide((prev) => ({
                              ...prev,
                              items: prev.items?.map((x, i) =>
                                i === idx ? { ...x, title: e.target.value } : x
                              ),
                            }))
                          }
                          placeholder="Card title"
                          className="w-full rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1 text-xs font-medium"
                        />
                        <div>
                          <div className="flex justify-between text-[10px] mb-0.5">
                            <span className="text-slate-400">Card body</span>
                            <span className={`font-mono-tabular ${over ? 'text-amber-500 font-semibold' : 'text-slate-400'}`}>
                              {(item.subtitle ?? '').length}/85
                            </span>
                          </div>
                          <textarea
                            rows={2}
                            value={item.subtitle ?? ''}
                            onChange={(e) =>
                              onUpdateSlide((prev) => ({
                                ...prev,
                                items: prev.items?.map((x, i) =>
                                  i === idx ? { ...x, subtitle: e.target.value } : x
                                ),
                              }))
                            }
                            className="w-full rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1 text-xs resize-none"
                          />
                        </div>
                      </div>
                    );
                  })()}
                </div>
              )}
            </div>
          </>
        )}

        {/* ================= TAB 2: HYBRID MEDIA PIPELINE ================= */}
        {activeTab === 'media' && (
          <>
            {/* 3-Tab Media Switcher */}
            <div className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-950">
              {(
                [
                  { id: 'search', label: 'Free Search' },
                  { id: 'ai', label: 'AI Generate' },
                  { id: 'upload', label: 'Upload' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setMediaSubtab(tab.id)}
                  className={`py-1.5 rounded-md text-[11px] font-semibold transition-colors whitespace-nowrap ${
                    mediaSubtab === tab.id
                      ? 'bg-white dark:bg-slate-800 text-emerald-700 dark:text-emerald-300 shadow-xs'
                      : 'text-slate-500 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {/* Smart Media Advisor */}
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 p-2.5 text-[11px] text-slate-600 dark:text-slate-300 leading-snug">
              <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                Smart Media Advisor:{' '}
              </span>
              {mediaSubtab === 'search'
                ? 'Use Free Search (Wikimedia Commons & Openverse) for authentic clinics, bed nets, and real-world scenes. Attribution auto-fills Stage 11.'
                : mediaSubtab === 'ai'
                  ? 'Use AI Generate for microscopic concepts, protective diagrams, or cohesive flat medical vector illustrations.'
                  : 'Uploaded photos are automatically resized to ≤900px WebP for fast low-bandwidth mobile loading.'}
            </div>

            {/* Active Image Focal-Point & Hotspot Pinning */}
            {slide.media?.url && (
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold flex items-center gap-1">
                    {placingHotspot ? (
                      <>
                        <MapPin className="w-3.5 h-3.5 text-emerald-500" />
                        Click image to drop Pin
                      </>
                    ) : (
                      <>
                        <Crosshair className="w-3.5 h-3.5 text-slate-400" />
                        Focal Point ({slide.media.focalPoint?.x ?? 50}%, {slide.media.focalPoint?.y ?? 50}%)
                      </>
                    )}
                  </span>
                  <button
                    type="button"
                    onClick={() => setPlacingHotspot((v) => !v)}
                    disabled={(slide.media.hotspots?.length ?? 0) >= 3 && !placingHotspot}
                    className={`text-[11px] font-semibold px-2 py-1 rounded-md border transition-colors ${
                      placingHotspot
                        ? 'border-emerald-500 bg-emerald-500 text-slate-950'
                        : 'border-slate-200 dark:border-slate-700 hover:border-emerald-500 disabled:opacity-40'
                    }`}
                  >
                    {placingHotspot ? 'Cancel Pin' : `+ Hotspot (${slide.media.hotspots?.length ?? 0}/3)`}
                  </button>
                </div>

                <div
                  onClick={handleFocalOrHotspotClick}
                  className={`relative h-32 rounded-xl overflow-hidden border border-slate-300 dark:border-slate-700 select-none ${
                    placingHotspot ? 'cursor-copy ring-2 ring-emerald-500' : 'cursor-crosshair'
                  }`}
                >
                  <img
                    src={selectedVisual??undefined}
                    alt={slide.media.alt}
                    referrerPolicy="no-referrer"
                    style={{
                      objectPosition: `${slide.media.focalPoint?.x ?? 50}% ${slide.media.focalPoint?.y ?? 50}%`,
                    }}
                    className="w-full h-full object-cover"
                  />
                  {/* Focal crosshair */}
                  <div
                    style={{
                      left: `${slide.media.focalPoint?.x ?? 50}%`,
                      top: `${slide.media.focalPoint?.y ?? 50}%`,
                    }}
                    className="absolute -translate-x-1/2 -translate-y-1/2 w-5 h-5 rounded-full border-2 border-white shadow bg-emerald-500/40 pointer-events-none"
                  />
                  {/* Existing hotspots */}
                  {(slide.media.hotspots ?? []).map((hs, idx) => (
                    <span
                      key={hs.id}
                      style={{ left: `${hs.x}%`, top: `${hs.y}%` }}
                      className="absolute -translate-x-1/2 -translate-y-1/2 w-5 h-5 rounded-full bg-slate-950 text-white text-[10px] font-bold flex items-center justify-center border border-emerald-400 pointer-events-none"
                    >
                      {idx + 1}
                    </span>
                  ))}
                </div>

                {/* Hotspot inline editor */}
                {(slide.media.hotspots ?? []).length > 0 && (
                  <div className="space-y-1.5">
                    {(slide.media.hotspots ?? []).map((hs, idx) => (
                      <div
                        key={hs.id}
                        className="rounded-lg border border-slate-200 dark:border-slate-800 p-2 space-y-1 bg-slate-50/70 dark:bg-slate-950/50"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono-tabular text-[10px] font-bold text-emerald-600 dark:text-emerald-400">
                            Pin {idx + 1} ({hs.x}%, {hs.y}%)
                          </span>
                          <button
                            type="button"
                            aria-label={`Remove hotspot ${idx + 1}`}
                            onClick={() =>
                              onUpdateSlide((prev) => ({
                                ...prev,
                                media: prev.media
                                  ? {
                                      ...prev.media,
                                      hotspots: prev.media.hotspots?.filter((h) => h.id !== hs.id),
                                    }
                                  : prev.media,
                              }))
                            }
                            className="text-slate-400 hover:text-rose-500"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                        <input
                          type="text"
                          value={hs.label}
                          onChange={(e) =>
                            onUpdateSlide((prev) => ({
                              ...prev,
                              media: prev.media
                                ? {
                                    ...prev.media,
                                    hotspots: prev.media.hotspots?.map((h) =>
                                      h.id === hs.id ? { ...h, label: e.target.value } : h
                                    ),
                                  }
                                : prev.media,
                            }))
                          }
                          className="w-full rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1 text-[11px] font-medium"
                        />
                        <input
                          type="text"
                          value={hs.detail}
                          onChange={(e) =>
                            onUpdateSlide((prev) => ({
                              ...prev,
                              media: prev.media
                                ? {
                                    ...prev.media,
                                    hotspots: prev.media.hotspots?.map((h) =>
                                      h.id === hs.id ? { ...h, detail: e.target.value } : h
                                    ),
                                  }
                                : prev.media,
                            }))
                          }
                          className="w-full rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1 text-[11px]"
                        />
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Subtab 1: Wikimedia Commons & Openverse Free Search */}
            {mediaSubtab === 'search' && (
              <div className="space-y-2.5">
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    runMediaSearch();
                  }}
                  className="flex gap-1.5"
                >
                  <div className="relative flex-1">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Search Wikimedia & Openverse..."
                      className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 pl-8 pr-2.5 py-1.5 text-xs focus:outline-none focus:border-emerald-500"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={searchLoading}
                    className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-500 transition-colors disabled:opacity-60 whitespace-nowrap"
                  >
                    {searchLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : 'Search'}
                  </button>
                </form>

                <div className="flex items-center gap-1">
                  {(['all', 'wikimedia', 'met-open-access'] as const).map((prov) => (
                    <button
                      key={prov}
                      type="button"
                      onClick={() => setSearchProvider(prov)}
                      className={`px-2 py-1 rounded text-[11px] font-medium capitalize transition-colors ${
                        searchProvider === prov
                          ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      {prov === 'all' ? 'All Open Sources' : prov === 'met-open-access'?'Met Open Access':prov}
                    </button>
                  ))}
                </div>

                {/* Quick search suggestions */}
                <div className="flex flex-wrap gap-1.5">
                  {Array.from(new Set([slide.defaultSearchQuery, slide.title, slide.subtitle].filter((v): v is string => !!v && v.length <= 100))).map(
                    (preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => {
                          setSearchQuery(preset);
                          runMediaSearch(preset);
                        }}
                        className="text-[11px] px-2 py-0.5 rounded border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-emerald-500"
                      >
                        {preset}
                      </button>
                    )
                  )}
                </div>

                {searchError && (
                  <p className="text-xs text-amber-600 dark:text-amber-400">{searchError}</p>
                )}

                {searchResults.length > 0 && (
                  <div className="grid grid-cols-2 gap-2">
                    {searchResults.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() =>
                          applyMediaAsset({
                            kind: 'stock',
                            url: item.url,
                            thumbUrl: item.thumbUrl,
                            alt: item.alt,
                            sourceProvider: item.sourceProvider,
                            attribution: item.attribution,
                            licenseUrl: item.licenseUrl,
                          })
                        }
                        className="group text-left rounded-xl overflow-hidden border border-slate-200 dark:border-slate-800 hover:border-emerald-500 transition-colors"
                      >
                        <div className="h-20 bg-slate-100 dark:bg-slate-950 overflow-hidden">
                          <img
                            src={item.thumbUrl}
                            alt={item.alt}
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover group-hover:scale-105 transition-transform"
                          />
                        </div>
                        <div className="p-1.5">
                          <div className="text-[10px] font-semibold truncate">{item.alt}</div>
                          <div className="text-[10px] text-slate-400 truncate">
                            {item.sourceProvider} · {item.license}
                          </div>
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Subtab 2: Guided AI Visual Generator */}
            {mediaSubtab === 'ai' && (
              <div className="space-y-2.5">
                <div>
                  <label htmlFor="ai-media-prompt" className="text-[11px] text-slate-500 block mb-1">
                    Describe the scene in plain English
                  </label>
                  <textarea
                    id="ai-media-prompt"
                    rows={3}
                    value={aiPrompt}
                    onChange={(e) => setAiPrompt(e.target.value)}
                    placeholder="e.g. A mother tucking a blue mosquito net around a child bed at dusk"
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2.5 py-1.5 text-xs focus:outline-none focus:border-emerald-500 resize-none"
                  />
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {AI_STYLE_CHIPS.map((chip) => (
                    <button
                      key={chip}
                      type="button"
                      onClick={() => setAiStyle(chip)}
                      className={`text-[11px] px-2.5 py-1 rounded-lg border font-medium transition-colors ${
                        aiStyle === chip
                          ? 'border-emerald-500 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                          : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      {chip}
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  disabled={aiLoading || !aiPrompt.trim()}
                  onClick={handleGenerateAiVisual}
                  className="w-full inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-500 transition-colors disabled:opacity-50"
                >
                  {aiLoading ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Wand2 className="w-3.5 h-3.5" />
                  )}
                  {aiLoading ? 'Generating 2 Options...' : 'Generate 2 Visual Options'}
                </button>

                {aiError && (
                  <p className="text-xs text-rose-500 leading-snug">{aiError}</p>
                )}

                {aiCandidates.length > 0 && (
                  <div className="grid grid-cols-2 gap-2">
                    {aiCandidates.map((cand) => (
                      <button
                        key={cand.id}
                        type="button"
                        onClick={() =>
                          applyMediaAsset({
                            kind: cand.sourceProvider==='flux-schnell'?'ai_generated':'stock',
                            url: cand.url,
                            thumbUrl: cand.thumbUrl,
                            alt: cand.alt,
                            sourceProvider: cand.sourceProvider,
                            licenseUrl:cand.licenseUrl,
                            attribution: cand.attribution,
                          })
                        }
                        className="text-left rounded-xl overflow-hidden border border-slate-200 dark:border-slate-800 hover:border-emerald-500 transition-colors"
                      >
                        <div className="h-24 bg-slate-900 overflow-hidden">
                          <LearnVisualImage
                            api={api} courseId={courseId} lessonId={slide.lessonId}
                            src={cand.thumbUrl}
                            alt={cand.alt}
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover"
                          />
                        </div>
                        <div className="p-1.5 text-[10px] font-semibold truncate">
                          {cand.label}
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Subtab 3: Local WebP Upload */}
            {mediaSubtab === 'upload' && (
              <div className="space-y-3">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={handleLocalUpload}
                  className="hidden"
                />
                <label className="flex items-start gap-2 text-xs mb-2"><input type="checkbox" checked={uploadRights} onChange={e=>{const confirmed=e.target.checked;setUploadRights(confirmed);if(confirmed&&slide.media?.kind==="upload"&&slide.media.url.startsWith("data:"))onUpdateSlide(prev=>({...prev,media:prev.media?{...prev.media,rightsConfirmed:true}:undefined}));}}/>I own or have permission to distribute this image.</label>
                <button
                  type="button"
                  disabled={!uploadRights}
                  onClick={() => fileInputRef.current?.click()}
                  className="w-full rounded-xl border-2 border-dashed border-slate-300 dark:border-slate-700 hover:border-emerald-500 py-8 px-4 flex flex-col items-center justify-center gap-2 text-center transition-colors"
                >
                  <Upload className="w-6 h-6 text-emerald-500" />
                  <div className="text-xs font-semibold">Upload Photo or Diagram</div>
                  <p className="text-[11px] text-slate-500 max-w-[26ch]">
                    Automatically resized to 900px WebP for low-bandwidth mobile study.
                  </p>
                </button>
                {uploadStatus && (
                  <div className="rounded-lg bg-emerald-500/10 border border-emerald-500/30 px-3 py-2 text-[11px] text-emerald-700 dark:text-emerald-300">
                    {uploadStatus}
                  </div>
                )}
              </div>
            )}
          </>
        )}

        {/* ================= TAB 3: UNIFIED ICON ENGINE ================= */}
        {activeTab === 'icons' && (
          <>
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold">Target Card</span>
              <button
                type="button"
                disabled={matchingIcons || activeItems.length === 0}
                onClick={handleAutoMatchIcons}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-600 text-white text-[11px] font-semibold hover:bg-emerald-500 disabled:opacity-50 whitespace-nowrap"
              >
                {matchingIcons ? (
                  <Loader2 className="w-3 h-3 animate-spin" />
                ) : (
                  <Wand2 className="w-3 h-3" />
                )}
                Auto-Match All Cards
              </button>
            </div>

            {activeItems.length > 0 ? (
              <div className="flex flex-wrap gap-1.5">
                {activeItems.map((it, idx) => (
                  <button
                    key={it.id}
                    type="button"
                    onClick={() => setIconTargetIdx(idx)}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-[11px] font-medium transition-colors ${
                      iconTargetIdx === idx
                        ? 'border-emerald-500 bg-emerald-500/12 text-emerald-700 dark:text-emerald-300'
                        : 'border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    <UnifiedIcon icon={it.icon} size={14} />
                    <span className="truncate max-w-[110px]">
                      {idx + 1}. {it.title}
                    </span>
                  </button>
                ))}
              </div>
            ) : (
              <p className="text-xs text-slate-500">
                Switch to a card-based template (Pointers Grid, Process Flow, Split Spotlight) to assign card icons.
              </p>
            )}

            {/* Icon Search & Pack Filter */}
            <div className="space-y-2">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={iconQuery}
                  onChange={(e) => setIconQuery(e.target.value)}
                  placeholder="Search mosquito, rdt, clinic, fever..."
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 pl-8 pr-2.5 py-1.5 text-xs focus:outline-none focus:border-emerald-500"
                />
              </div>

              <div className="flex flex-wrap gap-1">
                {(
                  [
                    { id: 'all', label: 'All' },
                    { id: 'health', label: 'Health' },
                    { id: 'phosphor', label: 'Duotone' },
                    { id: 'lucide', label: 'Line' },
                    { id: 'emoji', label: 'Stickers' },
                  ] as const
                ).map((pack) => (
                  <button
                    key={pack.id}
                    type="button"
                    onClick={() => setIconPackFilter(pack.id)}
                    className={`px-2 py-1 rounded text-[11px] font-medium transition-colors ${
                      iconPackFilter === pack.id
                        ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    {pack.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Icon Grid */}
            <div className="grid grid-cols-3 gap-1.5">
              {filteredIcons.map((entry) => {
                const ref: IconRef = {
                  pack: entry.pack,
                  name: entry.name,
                  fallbackEmoji: entry.fallbackEmoji,
                  tone: entry.defaultTone,
                };
                const isSelected =
                  activeItems[iconTargetIdx]?.icon?.pack === entry.pack &&
                  activeItems[iconTargetIdx]?.icon?.name === entry.name;

                return (
                  <button
                    key={`${entry.pack}:${entry.name}`}
                    type="button"
                    onClick={() => {
                      if (activeItems.length === 0) return;
                      onUpdateSlide((prev) => ({
                        ...prev,
                        items: prev.items?.map((item, idx) =>
                          idx === iconTargetIdx ? { ...item, icon: ref } : item
                        ),
                      }));
                    }}
                    className={`rounded-xl border p-2 flex flex-col items-center gap-1.5 text-center transition-colors ${
                      isSelected
                        ? 'border-emerald-500 bg-emerald-500/12'
                        : 'border-slate-200 dark:border-slate-800 hover:border-emerald-500/60'
                    }`}
                  >
                    <UnifiedIcon icon={ref} size={22} boxed />
                    <span className="text-[10px] leading-tight line-clamp-1 w-full">
                      {entry.label}
                    </span>
                  </button>
                );
              })}
            </div>
          </>
        )}

        {/* ================= TAB 4: CAPTION-TO-CARD SYNC ================= */}
        {activeTab === 'sync' && (
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <div className="text-xs font-semibold">Caption-to-Card Binder</div>
                <p className="text-[11px] text-slate-500">
                  Bind each spoken cue to highlight a card or hotspot.
                </p>
              </div>
              <button
                type="button"
                onClick={() =>
                  onUpdateSlide((prev) => ({
                    ...prev,
                    captions: [
                      ...prev.captions,
                      {
                        id: `cue-${Date.now()}`,
                        text: 'Add spoken narration for this step...',
                        highlightIndex: null,
                        estSeconds: 4.0,
                      },
                    ],
                  }))
                }
                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-[11px] font-semibold hover:border-emerald-500 whitespace-nowrap"
              >
                <Plus className="w-3 h-3" />
                Cue
              </button>
            </div>

            <div className="space-y-2.5">
              {slide.captions.map((cue, cIdx) => {
                const isBinding = bindingCueId === cue.id;
                return (
                  <div
                    key={cue.id}
                    className={`rounded-xl border p-2.5 space-y-2 transition-colors ${
                      isBinding
                        ? 'border-amber-500 bg-amber-500/10'
                        : 'border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono-tabular text-[11px] font-bold text-emerald-600 dark:text-emerald-400">
                        Cue {cIdx + 1} · {cue.estSeconds}s
                      </span>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => onPreviewCueAudio(cue.id)}
                          title="Speak this cue"
                          className="p-1 rounded hover:bg-slate-200 dark:hover:bg-slate-800 text-slate-500 hover:text-emerald-500"
                        >
                          <Volume2 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onSetBindingCueId(isBinding ? null : cue.id)}
                          className={`px-2 py-0.5 rounded text-[10px] font-semibold border transition-colors ${
                            isBinding
                              ? 'border-amber-500 bg-amber-500 text-slate-950'
                              : 'border-slate-300 dark:border-slate-700 hover:border-emerald-500'
                          }`}
                        >
                          {isBinding ? 'Click a card...' : 'Bind on Slide'}
                        </button>
                        {slide.captions.length > 1 && (
                          <button
                            type="button"
                            aria-label="Delete cue"
                            onClick={() =>
                              onUpdateSlide((prev) => ({
                                ...prev,
                                captions: prev.captions.filter((c) => c.id !== cue.id),
                              }))
                            }
                            className="p-1 rounded text-slate-400 hover:text-rose-500"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                    </div>

                    <textarea
                      rows={2}
                      value={cue.text}
                      onChange={(e) =>
                        onUpdateSlide((prev) => ({
                          ...prev,
                          captions: prev.captions.map((c) =>
                            c.id === cue.id ? { ...c, text: e.target.value } : c
                          ),
                        }))
                      }
                      className="w-full rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1 text-xs resize-none"
                    />

                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="text-[10px] text-slate-500 block mb-0.5">
                          Highlight Card
                        </label>
                        <Select
                          aria-label="Highlight Card"
                          sizing="stretch"
                          value={cue.highlightIndex === null ? 'none' : String(cue.highlightIndex)}
                          onValueChange={(next) => {
                            const val = next === 'none' ? null : Number(next);
                            onUpdateSlide((prev) => ({
                              ...prev,
                              captions: prev.captions.map((c) =>
                                c.id === cue.id ? { ...c, highlightIndex: val } : c
                              ),
                            }));
                          }}
                          className="min-h-9 rounded-lg px-2 py-1 text-[11px]"
                        >
                          <option value="none">None (Overview)</option>
                          {activeItems.map((it, idx) => (
                            <option key={it.id} value={idx}>
                              Card 0{idx + 1} · {it.title.slice(0, 18)}
                            </option>
                          ))}
                        </Select>
                      </div>

                      <div>
                        <label className="text-[10px] text-slate-500 block mb-0.5">
                          Duration (sec)
                        </label>
                        <input
                          type="number"
                          min={2}
                          max={15}
                          step={0.5}
                          value={cue.estSeconds}
                          onChange={(e) =>
                            onUpdateSlide((prev) => ({
                              ...prev,
                              captions: prev.captions.map((c) =>
                                c.id === cue.id
                                  ? { ...c, estSeconds: Math.max(2, Number(e.target.value) || 4) }
                                  : c
                              ),
                            }))
                          }
                          className="w-full rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1 text-[11px] font-mono-tabular"
                        />
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
