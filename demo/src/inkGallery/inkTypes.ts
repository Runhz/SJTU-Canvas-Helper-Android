export interface InkPrototypeHandle {
  setProgress: (completed: number, total: number) => void;
  triggerInteract: () => void;
  setPaused: (paused: boolean) => void;
  setDark: (dark: boolean) => void;
  resize: () => void;
  dispose: () => void;
}

export interface InkGalleryPalette {
  ink: number;
  inkSoft: number;
  paperLit: number;
  midWash: number;
  charcoalShadow: number;
  mistWash: number;
  cinnabar: number;
  isDark: boolean;
}

export function getInkGalleryColors(dark: boolean): InkGalleryPalette {
  if (dark) {
    return {
      ink: 0xece8df,
      inkSoft: 0x9b968c,
      paperLit: 0xd4cec3,
      midWash: 0x45423d,
      charcoalShadow: 0x1e1d1a,
      mistWash: 0x3a3833,
      cinnabar: 0xd45d47,
      isDark: true,
    };
  }
  return {
    ink: 0x141312,
    inkSoft: 0x5c5850,
    paperLit: 0xfaf7f0,
    midWash: 0xd8d3c8,
    charcoalShadow: 0x262421,
    mistWash: 0xc2bdb2,
    cinnabar: 0xb63d2b,
    isDark: false,
  };
}
