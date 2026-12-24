import { File, FileArchive, FileCode2, FileSpreadsheet, FileText, Film, Image, Music, Presentation } from 'lucide-react';

export type FileTone = 'pdf' | 'ppt' | 'doc' | 'xls' | 'zip' | 'video' | 'image' | 'audio' | 'code' | 'other';

export interface FileTypeMeta {
  label: string;
  tone: FileTone;
  Icon: typeof FileText;
}

const CODE_EXTS = new Set([
  'py', 'js', 'ts', 'tsx', 'jsx', 'c', 'cpp', 'cc', 'h', 'hpp',
  'java', 'rs', 'go', 'm', 'ipynb', 'md', 'txt', 'json', 'yaml', 'yml',
  'xml', 'html', 'css', 'sql', 'sh', 'srt', 'vtt',
]);

export function fileTypeInfo(name: string, kind?: string): FileTypeMeta {
  const cleanName = String(name || '').trim();
  const dot = cleanName.lastIndexOf('.');
  const rawExt = dot > 0 && dot < cleanName.length - 1 ? cleanName.slice(dot + 1).toLowerCase() : '';
  const ext = rawExt || String(kind || '').trim().toLowerCase();

  if (ext === 'pdf') return { label: 'PDF', tone: 'pdf', Icon: FileText };
  if (ext === 'ppt' || ext === 'pptx' || ext === 'key') return { label: 'PPT', tone: 'ppt', Icon: Presentation };
  if (ext === 'doc' || ext === 'docx' || ext === 'rtf') return { label: 'DOC', tone: 'doc', Icon: FileText };
  if (ext === 'xls' || ext === 'xlsx' || ext === 'csv') return { label: 'XLS', tone: 'xls', Icon: FileSpreadsheet };
  if (ext === 'zip' || ext === 'rar' || ext === '7z' || ext === 'tar' || ext === 'gz') return { label: 'ZIP', tone: 'zip', Icon: FileArchive };
  if (ext === 'mp4' || ext === 'mov' || ext === 'mkv' || ext === 'webm' || ext === 'avi') return { label: 'MP4', tone: 'video', Icon: Film };
  if (ext === 'png' || ext === 'jpg' || ext === 'jpeg' || ext === 'webp' || ext === 'gif' || ext === 'svg') return { label: 'IMG', tone: 'image', Icon: Image };
  if (ext === 'mp3' || ext === 'wav' || ext === 'm4a' || ext === 'flac') return { label: 'AUD', tone: 'audio', Icon: Music };
  if (CODE_EXTS.has(ext)) {
    const label = ext.toUpperCase().slice(0, 5) || 'TXT';
    return { label, tone: 'code', Icon: FileCode2 };
  }
  const fallback = (ext || 'FILE').toUpperCase().slice(0, 5);
  return { label: fallback, tone: 'other', Icon: File };
}

export function FileTypeBadge({
  name,
  kind,
  size = 'md',
}: {
  name: string;
  kind?: string;
  size?: 'sm' | 'md';
}) {
  const { label, tone, Icon } = fileTypeInfo(name, kind);
  return (
    <span className={`file-type-badge file-tone-${tone} ${size}`} aria-hidden="true">
      <Icon size={size === 'sm' ? 18 : 20} strokeWidth={1.8} />
      <em>{label}</em>
    </span>
  );
}
