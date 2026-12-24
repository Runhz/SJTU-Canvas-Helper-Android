import { useMemo, useState } from 'react';
import * as runtime from '../runtime';
import { AnimatePresence } from 'motion/react';
import * as m from 'motion/react-m';
import { CalendarClock, ChevronDown, ChevronRight, ClipboardCheck, Sparkles } from 'lucide-react';
import { HOUR, type Assignment, type Course, countdown, formatDate } from '../domain';

export function ProactiveBriefing({
  assignments,
  courses,
  now,
  disconnected=false,
  onLaunchAgent,
}: {
  disconnected?: boolean;
  assignments: readonly Assignment[];
  courses: readonly Course[];
  now: number;
  onLaunchAgent: (title: string, initialQuestion: string) => void;
}) {
  const [collapsed, setCollapsed] = useState(false);

  const summary = useMemo(() => {
    const pending = assignments.filter(a => a.submission === 'unsubmitted');
    const overdue = pending
      .filter(a => a.dueAt > 0 && a.dueAt < 1e15 && a.dueAt <= now && !a.deadlineUncertain)
      .sort((a, b) => a.dueAt - b.dueAt);
    const due48h = pending
      .filter(a => a.dueAt > now && a.dueAt < 1e15 && a.dueAt - now <= 48 * HOUR && !a.deadlineUncertain)
      .sort((a, b) => a.dueAt - b.dueAt);
    const priorityList = [...overdue, ...due48h].slice(0, 3);
    const recentFiles = courses.reduce((n, c) => n + c.files.length, 0);
    return { overdue, due48h, priorityList, pendingCount: pending.length, recentFiles };
  }, [assignments, courses, now]);

  const courseName = (id: string) => courses.find(c => c.id === id)?.name || '课程';

  const buildPlanPrompt = () => {
    const lines = summary.priorityList.map(item => {
      const due = formatDate(item.dueAt);
      const rest = countdown(item.dueAt, now);
      return `- [${courseName(item.courseId)}] ${item.title}（截止：${due}，${rest}）`;
    });
    return [
      '请先使用 plan_and_track 工具，为我制定一份今天与明日的可执行学习攻坚计划。',
      lines.length
        ? `当前最优先待办如下：\n${lines.join('\n')}`
        : `当前 48 小时内无临近截止作业（共 ${summary.pendingCount} 份待办），请帮我安排 45 分钟主动巩固节奏。`,
      '要求：拆分时间块与自查标准；涉及只读课内信息可用 canvas_course_query 核实，绝不自动提交任何内容。',
    ].join('\n\n');
  };

  const firstItem = summary.priorityList[0];

  return (
    <section className="briefing-card" aria-label="今日主动学习简报">
      <div className="briefing-head">
        <div className="briefing-title">
          <Sparkles size={15} />
          <strong>今日智能简报</strong>
          <span className="pill gray">本机零消耗感知</span>
        </div>
        <button
          type="button"
          className="text-button"
          aria-expanded={!collapsed}
          onClick={() => setCollapsed(v => !v)}
        >
          {collapsed ? '展开' : '收起'}
          <ChevronDown
            size={14}
            style={{
              transform: collapsed ? 'rotate(-90deg)' : 'rotate(0deg)',
              transition: 'transform .18s ease',
            }}
          />
        </button>
      </div>

      {import.meta.env.VITEST || !runtime.NATIVE ? (!collapsed ? (
        <div className="briefing-body">{renderBody()}</div>
      ) : null) : (
        <AnimatePresence initial={false}>
          {!collapsed && <m.div
            key="briefing-body"
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
            style={{ overflow: 'hidden' }}
          >
            <div className="briefing-body">{renderBody()}</div>
          </m.div>}
        </AnimatePresence>
      )}
    </section>
  );

  function renderBody() {
    return (
        <>
          <p className="briefing-metrics">
            <CalendarClock size={14} />
            <span>
              48 小时内 <b>{summary.due48h.length}</b> 项待交
              {summary.overdue.length > 0 ? ` · ${summary.overdue.length} 项已逾期` : ''}
              {summary.recentFiles > 0 ? ` · 已加载 ${summary.recentFiles} 份课件` : ''}
            </span>
          </p>

          {firstItem ? (
            <p className="briefing-highlight">
              最紧迫：<strong>{courseName(firstItem.courseId)}</strong> · {firstItem.title}（
              {countdown(firstItem.dueAt, now)}）
            </p>
          ) : (
            <p className="briefing-highlight">{disconnected?'连接 Canvas 后，这里会汇总近期截止、逾期作业和课程资料。':'近期截止节奏平稳，适合巩固薄弱知识点或预习新讲义。'}</p>
          )}

          <div className="briefing-actions">
            <button
              type="button"
              className="button primary"
              onClick={() => onLaunchAgent('今日攻坚计划', buildPlanPrompt())}
            >
              <Sparkles size={14} />
              生成今日攻坚计划
            </button>
            {firstItem && (
              <>
                <button
                  type="button"
                  className="button secondary"
                  onClick={() =>
                    onLaunchAgent(
                      `${firstItem.title} · 交前体检`,
                      `请担任我的交前作业体检官，帮我对照核查「${courseName(firstItem.courseId)} - ${firstItem.title}」（课程 ID：${firstItem.courseId}）：先用 canvas_course_query 查清题目要求，若我有计算步骤请用 compute_verify 验算，输出逐条核查清单与常见边界提醒（绝不代写整份答案，也不自动提交）。`,
                    )
                  }
                >
                  <ClipboardCheck size={14} />
                  交前作业体检
                </button>
                <button
                  type="button"
                  className="button secondary"
                  onClick={() =>
                    onLaunchAgent(
                      `${firstItem.title} · 拆解引导`,
                      `请帮我拆解这项最紧迫作业：「${courseName(firstItem.courseId)} - ${firstItem.title}」。请先用 canvas_course_query 查询课程 ${firstItem.courseId} 的相关资料与说明，再给出第一小步动手清单（只提供引导，不替我写答案或提交）。`,
                    )
                  }
                >
                  拆解最紧迫任务
                  <ChevronRight size={14} />
                </button>
              </>
            )}
          </div>
        </>
    );
  }
}
