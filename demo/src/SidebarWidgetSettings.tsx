import { Modal } from './Modal';

export const WIDGETS = {
  todos: '待办',
  replies: '回答回复',
  search: '全局搜索',
  memory: 'RAG 记忆',
  patrol: '立即巡检',
  hanlu: '涵鹿',
  deadline: '临近截止',
  focus: '专注钟',
  activity: '异步任务动态',
  usage: '用量统计',
};

export type SidebarWidgetId = keyof typeof WIDGETS;
export const defaultSidebarWidgets = Object.keys(WIDGETS) as SidebarWidgetId[];
const workbenchWidgets: SidebarWidgetId[] = ['search', 'memory', 'patrol', 'hanlu'];
export type SidebarCardId = Exclude<SidebarWidgetId, 'search' | 'memory' | 'patrol' | 'hanlu'> | 'workbench';

export function sidebarCardId(id: SidebarWidgetId): SidebarCardId {
  return workbenchWidgets.includes(id) ? 'workbench' : id as SidebarCardId;
}

export function moveSidebarCard(widgets: SidebarWidgetId[], from: SidebarCardId, to: SidebarCardId): SidebarWidgetId[] {
  const order = [...new Set(widgets.map(sidebarCardId))];
  const source = order.indexOf(from), target = order.indexOf(to);
  if (source < 0 || target < 0 || source === target) return widgets;
  order.splice(source, 1);
  order.splice(target, 0, from);
  return order.flatMap(card => widgets.filter(id => sidebarCardId(id) === card));
}

export function decodeSidebarWidgets(value: unknown): SidebarWidgetId[] {
  if (!Array.isArray(value)) return defaultSidebarWidgets;
  return [...new Set(value.filter((id): id is SidebarWidgetId => defaultSidebarWidgets.includes(id)))];
}

export function SidebarWidgetSettings({ selected, onChange, onClose }: {
  selected: SidebarWidgetId[];
  onChange: (widgets: SidebarWidgetId[]) => void;
  onClose: () => void;
}) {
  return <Modal title="编辑侧栏小组件" subtitle="选择要显示的入口。在侧栏拖动卡片调整顺序，键盘可用 Alt + ↑ / ↓。" onClose={onClose}>
    {defaultSidebarWidgets.map(id => <label className="toggle-row" key={id}>
      <span><strong>{WIDGETS[id]}</strong></span>
      <input type="checkbox" checked={selected.includes(id)} onChange={event =>
        onChange(event.target.checked ? [...selected, id] : selected.filter(widget => widget !== id))
      } />
      <i className="toggle" aria-hidden="true" />
    </label>)}
    <div className="sidebar-widget-settings-actions">
      <button type="button" className="button secondary" onClick={() => onChange(defaultSidebarWidgets)}>恢复默认</button>
      <button type="button" className="button primary" onClick={onClose}>完成</button>
    </div>
  </Modal>;
}
