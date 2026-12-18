"use client";

import React from 'react';
import {
  Activity,
  AlertTriangle,
  Award,
  BookOpen,
  CheckCircle2,
  Clock,
  Droplets,
  HeartPulse,
  Home,
  Info,
  Microscope,
  Play,
  Shield,
  Sparkles,
  Stethoscope,
  Sun,
  Thermometer,
  Users,
} from 'lucide-react';
import type { IconPack, IconRef, IconTone } from '../ai/providers.js';

export interface IconCatalogEntry {
  pack: IconPack;
  name: string;
  label: string;
  keywords: string[];
  fallbackEmoji: string;
  defaultTone: IconTone;
}

export const ICON_CATALOG: IconCatalogEntry[] = [
  // Health Icons (CC0-inspired Medical & Public Health SVG Pack)
  { pack: 'health', name: 'mosquito', label: 'Anopheles Mosquito', keywords: ['mosquito', 'anopheles', 'bite', 'vector', 'malaria', 'insect'], fallbackEmoji: '🦟', defaultTone: 'rose' },
  { pack: 'health', name: 'bed-net', label: 'Mosquito Bed Net', keywords: ['net', 'llin', 'sleep', 'bed', 'canopy', 'tuck', 'night'], fallbackEmoji: '🛏️', defaultTone: 'sky' },
  { pack: 'health', name: 'rdt-cassette', label: 'RDT Test Cassette', keywords: ['rdt', 'test', 'cassette', 'diagnostic', 'rapid', 'confirm'], fallbackEmoji: '🧪', defaultTone: 'indigo' },
  { pack: 'health', name: 'thermometer', label: 'Fever Thermometer', keywords: ['fever', 'temperature', 'thermometer', 'hot', 'chills', 'heat'], fallbackEmoji: '🌡️', defaultTone: 'amber' },
  { pack: 'health', name: 'clinic', label: 'Community Clinic', keywords: ['clinic', 'hospital', 'health center', 'facility', 'nurse', 'doctor'], fallbackEmoji: '🏥', defaultTone: 'emerald' },
  { pack: 'health', name: 'blood-drop', label: 'Blood Drop', keywords: ['blood', 'drop', 'finger', 'prick', 'parasite', 'red'], fallbackEmoji: '🩸', defaultTone: 'rose' },
  { pack: 'health', name: 'medicine', label: 'ACT Medicine Pack', keywords: ['act', 'medicine', 'pill', 'drug', 'dose', 'treatment', 'complete'], fallbackEmoji: '💊', defaultTone: 'emerald' },
  { pack: 'health', name: 'water-drop', label: 'Standing Water', keywords: ['water', 'drain', 'puddle', 'stagnant', 'breeding', 'rain'], fallbackEmoji: '💧', defaultTone: 'sky' },
  { pack: 'health', name: 'baby-care', label: 'Mother & Child', keywords: ['child', 'baby', 'pregnant', 'family', 'mother', 'infant', 'under-5'], fallbackEmoji: '👶', defaultTone: 'emerald' },
  { pack: 'health', name: 'shield-health', label: 'Health Shield', keywords: ['protect', 'shield', 'prevent', 'immunity', 'safe', 'defense'], fallbackEmoji: '🛡️', defaultTone: 'emerald' },
  { pack: 'health', name: 'ambulance', label: 'Emergency Referral', keywords: ['ambulance', 'emergency', 'urgent', 'refer', 'hospital', 'danger'], fallbackEmoji: '🚑', defaultTone: 'rose' },
  { pack: 'health', name: 'handwash', label: 'Hygiene & Care', keywords: ['wash', 'clean', 'hygiene', 'hands', 'soap', 'sanitation'], fallbackEmoji: '🧼', defaultTone: 'sky' },

  // Phosphor Duotone Pack (Two-tone tinted SVG icons)
  { pack: 'phosphor', name: 'shield-duotone', label: 'Protection Shield', keywords: ['shield', 'barrier', 'protect', 'safe', 'guard'], fallbackEmoji: '🛡️', defaultTone: 'emerald' },
  { pack: 'phosphor', name: 'clock-duotone', label: '24-Hour Window', keywords: ['clock', 'time', '24', 'hour', 'rapid', 'fast', 'early'], fallbackEmoji: '⏱️', defaultTone: 'amber' },
  { pack: 'phosphor', name: 'warning-duotone', label: 'Danger Sign Alert', keywords: ['warning', 'danger', 'alert', 'convulsion', 'severe', 'urgent'], fallbackEmoji: '⚠️', defaultTone: 'rose' },
  { pack: 'phosphor', name: 'check-circle-duotone', label: 'Verified Fact', keywords: ['check', 'fact', 'verified', 'done', 'true', 'correct'], fallbackEmoji: '✅', defaultTone: 'emerald' },
  { pack: 'phosphor', name: 'lightning-duotone', label: 'Fast Action', keywords: ['action', 'fast', 'response', 'energy', 'impact'], fallbackEmoji: '⚡', defaultTone: 'amber' },
  { pack: 'phosphor', name: 'heart-duotone', label: 'Family Care', keywords: ['heart', 'care', 'life', 'health', 'love', 'wellbeing'], fallbackEmoji: '💚', defaultTone: 'rose' },
  { pack: 'phosphor', name: 'sun-duotone', label: 'Dusk to Dawn', keywords: ['sun', 'dusk', 'dawn', 'evening', 'day', 'light'], fallbackEmoji: '🌅', defaultTone: 'amber' },
  { pack: 'phosphor', name: 'microscope-duotone', label: 'Parasite Science', keywords: ['microscope', 'lab', 'science', 'parasite', 'cells', 'liver'], fallbackEmoji: '🔬', defaultTone: 'indigo' },
  { pack: 'phosphor', name: 'users-duotone', label: 'Community Action', keywords: ['community', 'people', 'group', 'village', 'team', 'household'], fallbackEmoji: '👥', defaultTone: 'sky' },
  { pack: 'phosphor', name: 'book-duotone', label: 'Field Guide', keywords: ['book', 'guide', 'learn', 'study', 'notes', 'outcomes'], fallbackEmoji: '📘', defaultTone: 'indigo' },
  { pack: 'phosphor', name: 'globe-duotone', label: 'Regional Impact', keywords: ['globe', 'world', 'africa', 'global', 'region', 'public'], fallbackEmoji: '🌍', defaultTone: 'sky' },
  { pack: 'phosphor', name: 'sparkle-duotone', label: 'Key Insight', keywords: ['insight', 'key', 'highlight', 'tip', 'summary'], fallbackEmoji: '✨', defaultTone: 'emerald' },

  // Lucide Crisp 2px Line Pack
  { pack: 'lucide', name: 'shield', label: 'Shield (Line)', keywords: ['shield', 'safe', 'protect'], fallbackEmoji: '🛡️', defaultTone: 'emerald' },
  { pack: 'lucide', name: 'thermometer', label: 'Thermometer (Line)', keywords: ['fever', 'temp', 'heat'], fallbackEmoji: '🌡️', defaultTone: 'amber' },
  { pack: 'lucide', name: 'alert-triangle', label: 'Alert Triangle', keywords: ['alert', 'danger', 'risk', 'myth'], fallbackEmoji: '⚠️', defaultTone: 'rose' },
  { pack: 'lucide', name: 'check-circle', label: 'Check Circle', keywords: ['check', 'pass', 'fact', 'done'], fallbackEmoji: '✅', defaultTone: 'emerald' },
  { pack: 'lucide', name: 'clock', label: 'Clock (Line)', keywords: ['clock', 'time', 'hours', 'window'], fallbackEmoji: '⏱️', defaultTone: 'amber' },
  { pack: 'lucide', name: 'stethoscope', label: 'Stethoscope', keywords: ['clinic', 'doctor', 'diagnose', 'medical'], fallbackEmoji: '🩺', defaultTone: 'sky' },
  { pack: 'lucide', name: 'heart-pulse', label: 'Vital Signs', keywords: ['pulse', 'heart', 'vital', 'health'], fallbackEmoji: '💓', defaultTone: 'rose' },
  { pack: 'lucide', name: 'droplets', label: 'Water Droplets', keywords: ['water', 'drain', 'puddle', 'rain'], fallbackEmoji: '💧', defaultTone: 'sky' },
  { pack: 'lucide', name: 'microscope', label: 'Microscope (Line)', keywords: ['lab', 'test', 'microscope', 'parasite'], fallbackEmoji: '🔬', defaultTone: 'indigo' },
  { pack: 'lucide', name: 'home', label: 'Household', keywords: ['home', 'house', 'family', 'room'], fallbackEmoji: '🏠', defaultTone: 'emerald' },
  { pack: 'lucide', name: 'award', label: 'Certificate Award', keywords: ['award', 'certificate', 'mastery', 'distinction'], fallbackEmoji: '🏅', defaultTone: 'amber' },
  { pack: 'lucide', name: 'book-open', label: 'Open Book', keywords: ['book', 'lesson', 'reference', 'source'], fallbackEmoji: '📖', defaultTone: 'indigo' },

  // Color Sticker Emoji Pack
  { pack: 'emoji', name: 'mosquito', label: 'Mosquito Sticker', keywords: ['mosquito', 'bite', 'vector'], fallbackEmoji: '🦟', defaultTone: 'rose' },
  { pack: 'emoji', name: 'bed', label: 'Bed Net Sticker', keywords: ['bed', 'sleep', 'net'], fallbackEmoji: '🛏️', defaultTone: 'sky' },
  { pack: 'emoji', name: 'test-tube', label: 'Test Sticker', keywords: ['test', 'rdt', 'lab'], fallbackEmoji: '🧪', defaultTone: 'indigo' },
  { pack: 'emoji', name: 'pill', label: 'Medicine Sticker', keywords: ['pill', 'act', 'dose'], fallbackEmoji: '💊', defaultTone: 'emerald' },
  { pack: 'emoji', name: 'hospital', label: 'Clinic Sticker', keywords: ['clinic', 'hospital'], fallbackEmoji: '🏥', defaultTone: 'emerald' },
  { pack: 'emoji', name: 'thermometer', label: 'Fever Sticker', keywords: ['fever', 'hot'], fallbackEmoji: '🌡️', defaultTone: 'amber' },
  { pack: 'emoji', name: 'shield', label: 'Shield Sticker', keywords: ['shield', 'protect'], fallbackEmoji: '🛡️', defaultTone: 'emerald' },
  { pack: 'emoji', name: 'warning', label: 'Urgent Sticker', keywords: ['warning', 'danger'], fallbackEmoji: '🚨', defaultTone: 'rose' },
];

export function resolveIconFromKeywords(text: string): IconRef {
  const q = text.toLowerCase();
  let best: IconCatalogEntry | null = null;
  let bestScore = 0;

  for (const entry of ICON_CATALOG) {
    let score = 0;
    for (const kw of entry.keywords) {
      if (q.includes(kw)) {
        score += kw.length > 4 ? 3 : 2;
      }
    }
    if (entry.pack === 'health' && score > 0) score += 1;
    if (score > bestScore) {
      bestScore = score;
      best = entry;
    }
  }

  if (best) {
    return {
      pack: best.pack,
      name: best.name,
      fallbackEmoji: best.fallbackEmoji,
      tone: best.defaultTone,
    };
  }
  return {
    pack: 'phosphor',
    name: 'sparkle-duotone',
    fallbackEmoji: '✨',
    tone: 'emerald',
  };
}

const TONE_CLASSES: Record<IconTone, { fg: string; bg: string; duotone: string }> = {
  emerald: {
    fg: 'text-emerald-600 dark:text-emerald-400',
    bg: 'bg-emerald-500/12 border-emerald-500/25',
    duotone: 'fill-emerald-500/20 stroke-emerald-600 dark:stroke-emerald-400',
  },
  sky: {
    fg: 'text-sky-600 dark:text-sky-400',
    bg: 'bg-sky-500/12 border-sky-500/25',
    duotone: 'fill-sky-500/20 stroke-sky-600 dark:stroke-sky-400',
  },
  amber: {
    fg: 'text-amber-600 dark:text-amber-400',
    bg: 'bg-amber-500/12 border-amber-500/25',
    duotone: 'fill-amber-500/20 stroke-amber-600 dark:stroke-amber-400',
  },
  rose: {
    fg: 'text-rose-600 dark:text-rose-400',
    bg: 'bg-rose-500/12 border-rose-500/25',
    duotone: 'fill-rose-500/20 stroke-rose-600 dark:stroke-rose-400',
  },
  indigo: {
    fg: 'text-indigo-600 dark:text-indigo-400',
    bg: 'bg-indigo-500/12 border-indigo-500/25',
    duotone: 'fill-indigo-500/20 stroke-indigo-600 dark:stroke-indigo-400',
  },
};

function renderHealthSvg(name: string, size: number) {
  const props = {
    width: size,
    height: size,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.8,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
  };

  switch (name) {
    case 'mosquito':
      return (
        <svg {...props}>
          <circle cx="12" cy="7.5" r="2" fill="currentColor" fillOpacity="0.2" />
          <path d="M12 9.5v5.5c0 1.4-.7 2.5-1.5 3.5" />
          <path d="M12 10.5c3.2-2.5 7.5-2.8 8.5-.5.8 1.8-2.2 3.2-6.5 2.5" fill="currentColor" fillOpacity="0.16" />
          <path d="M12 10.5c-3.2-2.5-7.5-2.8-8.5-.5-.8 1.8 2.2 3.2 6.5 2.5" fill="currentColor" fillOpacity="0.16" />
          <path d="M12 5.5V2.5" />
          <path d="M9.5 13.5 5 17.5M14.5 13.5 19 17.5M10 15.5 7 20.5M14 15.5 17 20.5" />
        </svg>
      );
    case 'bed-net':
      return (
        <svg {...props}>
          <path d="M12 3 4 12.5v6.5h16v-6.5L12 3Z" fill="currentColor" fillOpacity="0.15" />
          <path d="M12 3v16M7.5 8.5h9M5.5 13h13" strokeOpacity="0.65" />
          <path d="M3 19h18M4 19v2M20 19v2" />
        </svg>
      );
    case 'rdt-cassette':
      return (
        <svg {...props}>
          <rect x="6.5" y="2.5" width="11" height="19" rx="2.5" fill="currentColor" fillOpacity="0.12" />
          <rect x="9" y="6" width="6" height="7" rx="1" fill="currentColor" fillOpacity="0.15" />
          <path d="M10 8.5h4M10 11h4" strokeWidth="2" />
          <circle cx="12" cy="17.5" r="1.6" fill="currentColor" />
        </svg>
      );
    case 'thermometer':
      return (
        <svg {...props}>
          <path d="M14 14.76V5a2 2 0 0 0-4 0v9.76a4 4 0 1 0 4 0Z" fill="currentColor" fillOpacity="0.18" />
          <circle cx="12" cy="17.5" r="1.6" fill="currentColor" />
          <path d="M12 10v6" />
          <path d="M16.5 7h2M16.5 10h1.5" />
        </svg>
      );
    case 'clinic':
      return (
        <svg {...props}>
          <path d="M4 20V7l8-4 8 4v13H4Z" fill="currentColor" fillOpacity="0.14" />
          <path d="M12 9v6M9 12h6" strokeWidth="2.2" />
          <path d="M2 20h20" />
        </svg>
      );
    case 'blood-drop':
      return (
        <svg {...props}>
          <path d="M12 3.2C8.5 8 6 11.4 6 14.5a6 6 0 1 0 12 0c0-3.1-2.5-6.5-6-11.3Z" fill="currentColor" fillOpacity="0.22" />
          <path d="M9.5 15.2a2.5 2.5 0 0 0 2.5 2.5" />
        </svg>
      );
    case 'medicine':
      return (
        <svg {...props}>
          <rect x="3.5" y="6.5" width="17" height="11" rx="5.5" transform="rotate(-35 12 12)" fill="currentColor" fillOpacity="0.16" />
          <path d="m8.8 8.8 6.4 6.4" />
        </svg>
      );
    case 'water-drop':
      return (
        <svg {...props}>
          <path d="M12 3.5c-3.8 4.9-6 8.2-6 11.2a6 6 0 1 0 12 0c0-3-2.2-6.3-6-11.2Z" fill="currentColor" fillOpacity="0.18" />
          <path d="M5 20.5c2-1 4-1 6 0s4 1 6 0" />
        </svg>
      );
    case 'baby-care':
      return (
        <svg {...props}>
          <circle cx="9" cy="7.5" r="2.8" fill="currentColor" fillOpacity="0.2" />
          <circle cx="16.5" cy="10.5" r="2.1" fill="currentColor" fillOpacity="0.2" />
          <path d="M4 19.5c.4-3.4 2.6-5.5 5-5.5s4.6 2.1 5 5.5" />
          <path d="M14 19.5c.3-2.3 1.4-3.8 3-3.8s2.7 1.5 3 3.8" />
        </svg>
      );
    case 'shield-health':
      return (
        <svg {...props}>
          <path d="M12 3 5 6v6c0 4.6 3 8.1 7 9.5 4-1.4 7-4.9 7-9.5V6l-7-3Z" fill="currentColor" fillOpacity="0.18" />
          <path d="M12 8.5v6M9 11.5h6" strokeWidth="2.1" />
        </svg>
      );
    case 'ambulance':
      return (
        <svg {...props}>
          <path d="M3 16V8a2 2 0 0 1 2-2h9v10H3Z" fill="currentColor" fillOpacity="0.16" />
          <path d="M14 10h4.2l2.8 3.2V16h-7v-6Z" />
          <circle cx="7.5" cy="17.5" r="2" fill="currentColor" fillOpacity="0.25" />
          <circle cx="17.5" cy="17.5" r="2" fill="currentColor" fillOpacity="0.25" />
          <path d="M8.5 9.2v3.6M6.7 11h3.6" />
        </svg>
      );
    case 'handwash':
      return (
        <svg {...props}>
          <path d="M7 13.5V8a1.5 1.5 0 0 1 3 0v4M10 11.5V6.5a1.5 1.5 0 0 1 3 0V12M13 12V8a1.5 1.5 0 0 1 3 0v5.5c0 3.5-2.2 6-5.5 6S5 17 5 14v-1.5" fill="currentColor" fillOpacity="0.14" />
          <circle cx="18.5" cy="5.5" r="1.5" fill="currentColor" fillOpacity="0.3" />
          <circle cx="19.5" cy="10" r="1" fill="currentColor" fillOpacity="0.3" />
        </svg>
      );
    default:
      return null;
  }
}

function renderPhosphorDuotoneSvg(name: string, size: number) {
  const props = {
    width: size,
    height: size,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.75,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
  };

  switch (name) {
    case 'shield-duotone':
      return (
        <svg {...props}>
          <path d="M12 2.8 4.5 6v5.8c0 4.9 3.2 8.7 7.5 10.2 4.3-1.5 7.5-5.3 7.5-10.2V6L12 2.8Z" fill="currentColor" fillOpacity="0.2" />
          <path d="m9 12.2 2 2 4.2-4.4" strokeWidth="2.1" />
        </svg>
      );
    case 'clock-duotone':
      return (
        <svg {...props}>
          <circle cx="12" cy="12" r="9" fill="currentColor" fillOpacity="0.18" />
          <path d="M12 7v5.2l3.4 2" strokeWidth="2" />
        </svg>
      );
    case 'warning-duotone':
      return (
        <svg {...props}>
          <path d="M10.3 3.9 2.4 17.6A2 2 0 0 0 4.1 20.5h15.8a2 2 0 0 0 1.7-2.9L13.7 3.9a2 2 0 0 0-3.4 0Z" fill="currentColor" fillOpacity="0.2" />
          <path d="M12 9.2v4.3" strokeWidth="2.1" />
          <circle cx="12" cy="16.8" r="1" fill="currentColor" />
        </svg>
      );
    case 'check-circle-duotone':
      return (
        <svg {...props}>
          <circle cx="12" cy="12" r="9" fill="currentColor" fillOpacity="0.2" />
          <path d="m8.5 12.2 2.4 2.4 4.8-5" strokeWidth="2.1" />
        </svg>
      );
    case 'lightning-duotone':
      return (
        <svg {...props}>
          <path d="M13 2.5 4.8 13.4H12l-1 8.1 8.2-10.9H12l1-8.1Z" fill="currentColor" fillOpacity="0.22" />
        </svg>
      );
    case 'heart-duotone':
      return (
        <svg {...props}>
          <path d="M12 20.5s-7.5-4.7-7.5-10.2a4.5 4.5 0 0 1 7.5-3.3 4.5 4.5 0 0 1 7.5 3.3c0 5.5-7.5 10.2-7.5 10.2Z" fill="currentColor" fillOpacity="0.22" />
        </svg>
      );
    case 'sun-duotone':
      return (
        <svg {...props}>
          <circle cx="12" cy="12" r="4.5" fill="currentColor" fillOpacity="0.24" />
          <path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M18.4 5.6 17 7M7 17l-1.4 1.4" />
        </svg>
      );
    case 'microscope-duotone':
      return (
        <svg {...props}>
          <path d="M10 4h4v8h-4z" transform="rotate(-20 12 8)" fill="currentColor" fillOpacity="0.22" />
          <path d="M6 20h12M8 16h8M14 11a5 5 0 0 1-2 9" />
        </svg>
      );
    case 'users-duotone':
      return (
        <svg {...props}>
          <circle cx="9.5" cy="8.5" r="3.2" fill="currentColor" fillOpacity="0.2" />
          <circle cx="16.2" cy="9.5" r="2.4" fill="currentColor" fillOpacity="0.16" />
          <path d="M3.5 19.5c.6-3.2 2.9-5 6-5s5.4 1.8 6 5" />
          <path d="M15.8 14.8c2.2.3 3.9 1.9 4.5 4.7" />
        </svg>
      );
    case 'book-duotone':
      return (
        <svg {...props}>
          <path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v16.5H6.5A2.5 2.5 0 0 0 4 22V5.5Z" fill="currentColor" fillOpacity="0.18" />
          <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" />
        </svg>
      );
    case 'globe-duotone':
      return (
        <svg {...props}>
          <circle cx="12" cy="12" r="9" fill="currentColor" fillOpacity="0.16" />
          <ellipse cx="12" cy="12" rx="4" ry="9" />
          <path d="M3.5 9h17M3.5 15h17" />
        </svg>
      );
    case 'sparkle-duotone':
      return (
        <svg {...props}>
          <path d="m12 3 2.2 6.8L21 12l-6.8 2.2L12 21l-2.2-6.8L3 12l6.8-2.2L12 3Z" fill="currentColor" fillOpacity="0.22" />
        </svg>
      );
    default:
      return null;
  }
}

function renderLucideIcon(name: string, size: number) {
  const props = { size, strokeWidth: 2 };
  switch (name) {
    case 'shield': return <Shield {...props} />;
    case 'thermometer': return <Thermometer {...props} />;
    case 'alert-triangle': return <AlertTriangle {...props} />;
    case 'check-circle': return <CheckCircle2 {...props} />;
    case 'clock': return <Clock {...props} />;
    case 'stethoscope': return <Stethoscope {...props} />;
    case 'heart-pulse': return <HeartPulse {...props} />;
    case 'droplets': return <Droplets {...props} />;
    case 'microscope': return <Microscope {...props} />;
    case 'home': return <Home {...props} />;
    case 'award': return <Award {...props} />;
    case 'book-open': return <BookOpen {...props} />;
    case 'users': return <Users {...props} />;
    case 'sun': return <Sun {...props} />;
    case 'activity': return <Activity {...props} />;
    case 'play': return <Play {...props} />;
    case 'info': return <Info {...props} />;
    case 'sparkles': return <Sparkles {...props} />;
    default: return null;
  }
}

interface UnifiedIconProps {
  icon?: IconRef;
  size?: number;
  boxed?: boolean;
  className?: string;
}

export const UnifiedIcon: React.FC<UnifiedIconProps> = ({
  icon,
  size = 22,
  boxed = false,
  className = '',
}) => {
  const safeIcon: IconRef = icon ?? {
    pack: 'phosphor',
    name: 'sparkle-duotone',
    fallbackEmoji: '✨',
    tone: 'emerald',
  };

  const tone = TONE_CLASSES[safeIcon.tone ?? 'emerald'];

  let glyph: React.ReactNode = null;
  if (safeIcon.pack === 'health') {
    glyph = renderHealthSvg(safeIcon.name, size);
  } else if (safeIcon.pack === 'phosphor') {
    glyph = renderPhosphorDuotoneSvg(safeIcon.name, size);
  } else if (safeIcon.pack === 'lucide') {
    glyph = renderLucideIcon(safeIcon.name, size);
  } else if (safeIcon.pack === 'emoji') {
    glyph = (
      <span
        role="img"
        aria-hidden="true"
        style={{ fontSize: Math.round(size * 0.92), lineHeight: 1 }}
      >
        {safeIcon.fallbackEmoji}
      </span>
    );
  }

  // Zero-broken-icons guarantee: always fall back cleanly to fallbackEmoji
  if (!glyph) {
    glyph = (
      <span
        role="img"
        aria-hidden="true"
        style={{ fontSize: Math.round(size * 0.92), lineHeight: 1 }}
      >
        {safeIcon.fallbackEmoji || '●'}
      </span>
    );
  }

  if (boxed) {
    return (
      <span
        className={`inline-flex items-center justify-center rounded-xl border shrink-0 ${tone.bg} ${tone.fg} ${className}`}
        style={{ width: size + 18, height: size + 18 }}
      >
        {glyph}
      </span>
    );
  }

  return <span className={`inline-flex items-center justify-center shrink-0 ${tone.fg} ${className}`}>{glyph}</span>;
};
