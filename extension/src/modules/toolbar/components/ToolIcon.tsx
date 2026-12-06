import type { ToolId } from '@wis/shared-types';
import {
  Accessibility,
  Boxes,
  Camera,
  Code2,
  Copy,
  FileText,
  Film,
  FolderArchive,
  GitCompare,
  Image,
  Layers,
  LayoutGrid,
  MonitorSmartphone,
  MousePointerClick,
  Palette,
  Replace,
  Ruler,
  SlidersHorizontal,
  Sparkles,
  Type,
  Wand2,
} from 'lucide-react';

interface ToolIconProps {
  readonly id: ToolId;
  readonly className?: string;
}

export function ToolIcon({ id, className = 'h-3.5 w-3.5' }: ToolIconProps) {
  switch (id) {
    case 'inspect':
      return <MousePointerClick className={className} aria-hidden="true" />;
    case 'clone-page':
      return <Copy className={className} aria-hidden="true" />;
    case 'design-md':
      return <FileText className={className} aria-hidden="true" />;
    case 'assets':
      return <Image className={className} aria-hidden="true" />;
    case 'colors':
      return <Palette className={className} aria-hidden="true" />;
    case 'fonts':
      return <Type className={className} aria-hidden="true" />;
    case 'measure':
      return <Ruler className={className} aria-hidden="true" />;
    case 'edit-text':
      return <Wand2 className={className} aria-hidden="true" />;
    case 'capture':
      return <Camera className={className} aria-hidden="true" />;
    case 'responsive':
      return <MonitorSmartphone className={className} aria-hidden="true" />;
    case 'arrange':
      return <SlidersHorizontal className={className} aria-hidden="true" />;
    case 'swap-font':
      return <Replace className={className} aria-hidden="true" />;
    case 'ai-slop':
      return <Sparkles className={className} aria-hidden="true" />;
    case 'tech-stack':
      return <Code2 className={className} aria-hidden="true" />;
    case 'flex-grid':
      return <LayoutGrid className={className} aria-hidden="true" />;
    case 'a11y':
      return <Accessibility className={className} aria-hidden="true" />;
    case 'design-system':
      return <Boxes className={className} aria-hidden="true" />;
    case 'visual-diff':
      return <GitCompare className={className} aria-hidden="true" />;
    case 'dom-layers':
      return <Layers className={className} aria-hidden="true" />;
    case 'animations':
      return <Film className={className} aria-hidden="true" />;
    case 'asset-library':
      return <FolderArchive className={className} aria-hidden="true" />;
  }
}
