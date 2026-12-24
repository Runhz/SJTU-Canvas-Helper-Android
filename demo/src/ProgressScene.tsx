import { Check } from 'lucide-react';
import { useCallback, useEffect, useId, useState } from 'react';
import './craneSteps.css';
import * as m from 'motion/react-m';
import { JELLY_SPRING, JELLY_TAP } from './motionPresets';
import shanshui from './inkGallery/shanshui.webp';
import plum from './inkGallery/plum.webp';
import moon from './inkGallery/moon.webp';

export const sceneArt = { shanshui, plum, moon };

export type ProgressSceneId = 'shanshui' | 'plum' | 'moon';

export const PROGRESS_SCENE_STORAGE_KEY = 'yansi-progress-scene';
const PROGRESS_SCENE_EVENT = 'yansi-progress-scene-changed';

export interface ProgressSceneMeta {
  id: ProgressSceneId;
  name: string;
  title: string;
  subtitle: string;
  hint: string;
  completeBadge: string;
  ariaTitle: string;
  isDefault?: boolean;
}

export const PROGRESS_SCENES: readonly ProgressSceneMeta[] = [
  {
    id: 'shanshui',
    name: '行舟破雾',
    title: '行舟破雾 · 墨韵渐显',
    subtitle: '乌篷轻舟破雾前行，披麻皴山水与山巅望月亭逐次苏醒',
    hint: '轻点水面可起涟漪',
    completeBadge: '已登顶',
    ariaTitle: '青云登阶',
    isDefault: true,
  },
  {
    id: 'plum',
    name: '墨梅初绽',
    title: '墨梅初绽 · 一业一花',
    subtitle: '苍劲寒梅六蕾，随课业进度次第舒展，纯墨唯点一星朱砂蕊',
    hint: '拖拽 360° 赏梅 · 轻点轻摇落瓣',
    completeBadge: '梅满枝头',
    ariaTitle: '墨梅初绽',
  },
  {
    id: 'moon',
    name: '云海观月',
    title: '云海观月 · 盈亏明晦',
    subtitle: '悬崖古松望月亭畔，立体水墨冰轮随课业盈满流云微澜',
    hint: '拖拽 360° 观月 · 轻点拂云映水',
    completeBadge: '皓月既望',
    ariaTitle: '云海观月',
  },
] as const;

export function resolveProgressScene(raw: string | null | undefined): ProgressSceneId {
  return PROGRESS_SCENES.some(item => item.id === raw) ? (raw as ProgressSceneId) : 'shanshui';
}

export function getProgressSceneMeta(id: ProgressSceneId): ProgressSceneMeta {
  return PROGRESS_SCENES.find(item => item.id === id) ?? PROGRESS_SCENES[0];
}

function preloadProgressSceneModule(id: ProgressSceneId): void {
  if (import.meta.env.MODE === 'test') return;
  if (id === 'plum') {
    void import('./inkGallery/sceneInkPlum');
  } else if (id === 'moon') {
    void import('./inkGallery/sceneInkMoon');
  } else {
    void import('./CraneStepsScene');
  }
}

export function useProgressScene() {
  const [scene, setSceneState] = useState<ProgressSceneId>(() => {
    try {
      return resolveProgressScene(localStorage.getItem(PROGRESS_SCENE_STORAGE_KEY));
    } catch {
      return 'shanshui';
    }
  });

  useEffect(() => {
    document.documentElement.dataset.progressScene = scene;
    try {
      localStorage.setItem(PROGRESS_SCENE_STORAGE_KEY, scene);
    } catch {
      /* Storage may be unavailable in restricted contexts. */
    }
  }, [scene]);

  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key === PROGRESS_SCENE_STORAGE_KEY) {
        setSceneState(resolveProgressScene(event.newValue));
      }
    };
    const onLocalChange = (event: Event) => {
      const detail = (event as CustomEvent<string>).detail;
      setSceneState(resolveProgressScene(detail));
    };
    window.addEventListener('storage', onStorage);
    window.addEventListener(PROGRESS_SCENE_EVENT, onLocalChange);
    return () => {
      window.removeEventListener('storage', onStorage);
      window.removeEventListener(PROGRESS_SCENE_EVENT, onLocalChange);
    };
  }, []);

  const setScene = useCallback((nextScene: ProgressSceneId) => {
    const resolved = resolveProgressScene(nextScene);
    preloadProgressSceneModule(resolved);
    setSceneState(resolved);
    try {
      localStorage.setItem(PROGRESS_SCENE_STORAGE_KEY, resolved);
    } catch {
      /* Storage may be unavailable in restricted contexts. */
    }
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent(PROGRESS_SCENE_EVENT, { detail: resolved }));
    }
  }, []);

  return { scene, setScene };
}

export function ProgressScenePicker({
  scene,
  onChange,
}: {
  scene: ProgressSceneId;
  onChange: (nextScene: ProgressSceneId) => void;
}) {
  const sealId = useId();
  return (
    <section className="theme-skin-section progress-scene-section" aria-label="案头水墨意象">
      <div className="theme-skin-section-head">
        <div>
          <strong>案头水墨意象</strong>
          <small>选择一幅水墨，随课业进度变化。切换后自动保存。</small>
        </div>
      </div>
      <div className="progress-scene-grid" role="radiogroup" aria-label="案头水墨意象选择">
        {PROGRESS_SCENES.map(item => {
          const selected = item.id === scene;
          return (
            <m.button
              whileHover={{ y: -3 }} whileTap={JELLY_TAP} transition={JELLY_SPRING}
              key={item.id}
              type="button"
              role="radio"
              aria-checked={selected}
              className={`theme-skin-card progress-scene-card ${selected ? 'selected' : ''}`}
              onClick={() => onChange(item.id)}
            >
              <span className="theme-skin-card-preview progress-scene-preview" aria-hidden="true">
                <img src={sceneArt[item.id]} alt="" decoding="async" draggable={false} />
              </span>
              <span className="theme-skin-card-meta progress-scene-card-meta">
                <span className="progress-scene-title-row">
                  <strong>
                    {item.name}
                    {item.isDefault && <em>默认</em>}
                  </strong>
                  {selected && <m.span layoutId={sealId} transition={JELLY_SPRING} className="ink-seal-mark" aria-hidden="true"><Check size={13} strokeWidth={3}/></m.span>}
                </span>
                <small>{item.subtitle}</small>
              </span>
            </m.button>
          );
        })}
      </div>
    </section>
  );
}
