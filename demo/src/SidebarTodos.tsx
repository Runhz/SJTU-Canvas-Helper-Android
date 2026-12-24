import { useEffect, useState } from 'react';
import { Modal } from './Modal';
import { cloudApi, type StudyTodo } from './cloud/cloudApi';

export function SidebarTodos({ onClose }: { onClose: () => void }) {
  const [items, setItems] = useState<StudyTodo[] | null>(null);
  const [editing, setEditing] = useState('');
  const [title, setTitle] = useState('');
  const [due, setDue] = useState('');
  const [pendingDelete, setPendingDelete] = useState('');
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let active = true;
    void cloudApi.listTodos().then(({ items }) => {
      if (active) setItems(items);
    }).catch(error => {
      if (active) setError(error instanceof Error ? error.message : '暂时无法读取待办');
    }).finally(() => {
      if (active) setBusy(false);
    });
    return () => { active = false; };
  }, [reload]);

  function edit(item?: StudyTodo) {
    setEditing(item?.id ?? '');
    setTitle(item?.title ?? '');
    setDue(item?.due_at ?? '');
  }

  async function mutate(action: () => Promise<void>) {
    setBusy(true);
    setError('');
    try {
      await action();
    } catch (error) {
      setError(error instanceof Error ? error.message : '待办保存失败，请重试');
    } finally {
      setBusy(false);
    }
  }

  function replaceItem(item: StudyTodo) {
    setItems(rows => rows?.some(row => row.id === item.id)
      ? rows.map(row => row.id === item.id ? item : row)
      : [item, ...(rows ?? [])]);
  }

  return <Modal title="待办" className="sidebar-todos" onClose={onClose}>
    {error && <p role="alert" className="sidebar-todo-error">{error}</p>}
    {!items && (busy ? <p role="status">正在读取待办…</p> : <button type="button" className="button secondary" onClick={() => {
      setBusy(true); setError(''); setReload(value => value + 1);
    }}>重试</button>)}
    {items && <>
      <form className="sidebar-todo-form" onSubmit={event => {
        event.preventDefault();
        if (busy || !title.trim()) return;
        void mutate(async () => {
          const input = { title: title.trim(), due_at: due.trim() };
          const { item } = editing ? await cloudApi.updateTodo(editing, input) : await cloudApi.addTodo(input);
          replaceItem(item);
          edit();
        });
      }}>
        <label>待办标题<input value={title} onChange={event => setTitle(event.target.value)} maxLength={240} required /></label>
        <label>截止时间<input value={due} onChange={event => setDue(event.target.value)} maxLength={64} placeholder="选填，例如 12 月 12 日 23:59" /></label>
        <div className="sidebar-widget-settings-actions">
          {editing && <button type="button" className="button secondary" disabled={busy} onClick={() => edit()}>取消编辑</button>}
          <button className="button primary" type="submit" disabled={busy || !title.trim()}>{editing ? '保存修改' : '添加待办'}</button>
        </div>
      </form>
      {!items.length && <p className="sidebar-todo-empty">暂无待办</p>}
      {!!items.length && <ul className="sidebar-todo-list">
        {[...items].sort((a, b) => Number(a.done) - Number(b.done)).map(item => <li key={item.id}>
          <label className="sidebar-todo-item">
            <input type="checkbox" aria-label={`${item.done ? '重新打开' : '完成'} ${item.title}`} checked={item.done} disabled={busy} onChange={event => {
              const done = event.target.checked;
              void mutate(async () => replaceItem((await cloudApi.updateTodo(item.id, { done })).item));
            }} />
            <span><strong>{item.title}</strong>{(item.course || item.due_at) && <small>{[item.course, item.due_at].filter(Boolean).join(' · ')}</small>}</span>
          </label>
          <div className="sidebar-todo-item-actions">
            {pendingDelete === item.id ? <>
              <button type="button" className="text-button" disabled={busy} onClick={() => setPendingDelete('')}>取消</button>
              <button type="button" className="text-button danger" disabled={busy} onClick={() => void mutate(async () => {
                await cloudApi.deleteTodo(item.id);
                setItems(rows => rows?.filter(row => row.id !== item.id) ?? []);
                setPendingDelete('');
                if (editing === item.id) edit();
              })}>确认删除</button>
            </> : <>
              <button type="button" className="text-button" aria-label={`编辑 ${item.title}`} disabled={busy} onClick={() => edit(item)}>编辑</button>
              <button type="button" className="text-button danger" aria-label={`删除 ${item.title}`} disabled={busy} onClick={() => setPendingDelete(item.id)}>删除</button>
            </>}
          </div>
        </li>)}
      </ul>}
    </>}
  </Modal>;
}
