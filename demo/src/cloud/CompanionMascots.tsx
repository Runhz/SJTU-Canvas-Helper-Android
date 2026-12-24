import hanluAtlas from './hanlu.webp';
import moli from './moli.webp';
import wentun from './wentun.webp';
import yuane from './yuane.webp';
import zhihe from './zhihe.webp';

export type CompanionMascotId = 'hanlu' | 'moli' | 'wentun' | 'yuane' | 'zhihe';

export interface CompanionMascotMeta {
  id: CompanionMascotId;
  name: string;
  tagline: string;
  vibe: string;
  accent: string;
}

export const COMPANION_MASCOTS: CompanionMascotMeta[] = [
  {
    id: 'hanlu',
    name: '涵鹿',
    tagline: '交大红金围巾小鹿 · 默认伴学助理',
    vibe: '灵动守候',
    accent: '#9f1d24',
  },
  {
    id: 'moli',
    name: '墨狸',
    tagline: '提暖灯夜读小黑猫 · 熬夜赶 DDL 搭子',
    vibe: '温灯护眼',
    accent: '#d98c3f',
  },
  {
    id: 'wentun',
    name: '稳豚',
    tagline: '戴圆镜顶橘卡皮巴拉 · 情绪稳定科研伙伴',
    vibe: '心态稳如山',
    accent: '#c97636',
  },
  {
    id: 'yuane',
    name: '源鹅',
    tagline: '涵泽湖思源小黑天鹅 · 交大校园彩蛋',
    vibe: '湖畔悠然',
    accent: '#7a222a',
  },
  {
    id: 'zhihe',
    name: '纸鹤',
    tagline: '朱砂印暖墨折纸鹤 · 极简克制风格',
    vibe: '素雅轻盈',
    accent: '#b83932',
  },
];

export function getMascotMeta(id?: string): CompanionMascotMeta {
  return COMPANION_MASCOTS.find(m => m.id === id) || COMPANION_MASCOTS[0];
}

const atlases: Record<CompanionMascotId, string> = { hanlu: hanluAtlas, moli, wentun, yuane, zhihe };

export function CompanionArtwork({
  mascotId = 'hanlu',
  size = 50,
  className = 'yansi-traveller-svg',
}: {
  mascotId?: CompanionMascotId | string;
  uid?: string;
  size?: number;
  compact?: boolean;
  className?: string;
}) {
  const id = getMascotMeta(mascotId).id;
  return <span aria-hidden="true" data-character={id} className={className + ' companion-sprite'}
    style={{width:size,height:size,backgroundImage:'url('+atlases[id]+')'}} />;
}
