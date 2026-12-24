import lanterncat from './avatars/lantern-cat.webp';
import ddlshiba from './avatars/ddl-shiba.webp';
import zencapybara from './avatars/zen-capybara.webp';
import scholargoose from './avatars/scholar-goose.webp';
import luckykoi from './avatars/lucky-koi.webp';
import coffeeowl from './avatars/coffee-owl.webp';

export interface AvatarPreset {
  id: string;
  name: string;
  tagline: string;
  bg: string;
  src: string;
}

export const AVATAR_PRESETS: AvatarPreset[] = [
  {
    id: 'lantern-cat',
    name: '提灯夜读猫',
    tagline: '灯火长明 · 伴学不打烊',
    bg: 'radial-gradient(circle at 32% 26%, #fff6e8 0%, #f5d8bc 68%, #eec9a8 100%)',
    src: lanterncat,
  },
  {
    id: 'ddl-shiba',
    name: '赶DDL柴犬',
    tagline: '离截止两小时 · 我还能肝',
    bg: 'radial-gradient(circle at 32% 26%, #fff9e6 0%, #f5dfa8 68%, #ebd08c 100%)',
    src: ddlshiba,
  },
  {
    id: 'zen-capybara',
    name: '稳住水豚',
    tagline: '实验报错？先把心态稳住',
    bg: 'radial-gradient(circle at 32% 26%, #edf4ea 0%, #d0dfc9 68%, #bed1b6 100%)',
    src: zencapybara,
  },
  {
    id: 'scholar-goose',
    name: '卷王学霸鹅',
    tagline: '公式推演中 · 请勿打扰',
    bg: 'radial-gradient(circle at 32% 26%, #edf4fc 0%, #d0e0f1 68%, #bed2ea 100%)',
    src: scholargoose,
  },
  {
    id: 'lucky-koi',
    name: '上岸锦鲤',
    tagline: '早八不迟到 · 满绩护体',
    bg: 'radial-gradient(circle at 32% 26%, #fff0f2 0%, #f6ced7 68%, #eeb9c6 100%)',
    src: luckykoi,
  },
  {
    id: 'coffee-owl',
    name: '咖啡夜行鸮',
    tagline: '冰美式续命 · 通宵推演',
    bg: 'radial-gradient(circle at 32% 26%, #f6efe8 0%, #e1d3c4 68%, #d2bfa9 100%)',
    src: coffeeowl,
  },
];

export function getAvatarPreset(id: string | null | undefined): AvatarPreset | undefined {
  return AVATAR_PRESETS.find(item => item.id === id);
}
