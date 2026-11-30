import React, { useMemo } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { BarChart3, CheckCircle2, Trash2, XCircle } from 'lucide-react';
import type { ExamSession, Question } from '../types';

interface AnalyticsViewProps {
  questions: Question[];
  sessions: ExamSession[];
  onInspectSession: (session: ExamSession) => void;
  onDeleteSession: (sessionId: string) => void;
}

export const AnalyticsView: React.FC<AnalyticsViewProps> = ({
  questions,
  sessions,
  onInspectSession,
  onDeleteSession,
}) => {
  const completed = useMemo(
    () =>
      sessions
        .filter((s) => s.status === 'completed')
        .sort((a, b) => a.createdAt - b.createdAt),
    [sessions]
  );

  const questionMap = useMemo(() => {
    const m = new Map<string, Question>();
    questions.forEach((q) => m.set(q.id, q));
    return m;
  }, [questions]);

  const trendData = useMemo(
    () =>
      completed.map((s, idx) => ({
        attempt: `#${idx + 1}`,
        label: `${s.moduleCode} (${new Date(s.updatedAt).toLocaleDateString()})`,
        score: s.scorePercent,
      })),
    [completed]
  );

  const topicAccuracyData = useMemo(() => {
    const map = new Map<string, { correct: number; total: number }>();
    completed.forEach((s) => {
      s.questionIds.forEach((qId) => {
        const q = questionMap.get(qId);
        if (!q) return;
        const curr = map.get(q.topic) || { correct: 0, total: 0 };
        curr.total += 1;
        if (s.answers[qId] === q.correctIndex) {
          curr.correct += 1;
        }
        map.set(q.topic, curr);
      });
    });
    return Array.from(map.entries())
      .map(([topic, stats]) => ({
        topic: topic.length > 26 ? `${topic.slice(0, 24)}…` : topic,
        accuracy: Math.round((stats.correct / stats.total) * 100),
        total: stats.total,
      }))
      .sort((a, b) => a.accuracy - b.accuracy)
      .slice(0, 8);
  }, [completed, questionMap]);

  const totalAnswered = completed.reduce(
    (sum, s) => sum + s.correctCount + s.incorrectCount,
    0
  );
  const totalCorrect = completed.reduce((sum, s) => sum + s.correctCount, 0);
  const overallAccuracy =
    totalAnswered > 0 ? Number(((totalCorrect / totalAnswered) * 100).toFixed(1)) : 0;
  const passRate =
    completed.length > 0
      ? Math.round((completed.filter((s) => s.passed).length / completed.length) * 100)
      : 0;
  const bestScore =
    completed.length > 0 ? Math.max(...completed.map((s) => s.scorePercent)) : 0;

  return (
    <div className="space-y-6">
      <div>
        <p className="font-mono text-xs font-bold uppercase tracking-[0.18em] text-[var(--accent-primary)]">
          PERFORMANCE TELEMETRY
        </p>
        <h1 className="mt-1 text-2xl font-extrabold tracking-tight text-[var(--text-primary)] sm:text-3xl">
          Performance Analytics
        </h1>
        <p className="mt-1 text-sm text-[var(--text-muted)]">
          Track score progression, topic accuracy, and exam pass rates against the 75% CAR-66 threshold.
        </p>
      </div>

      {completed.length === 0 ? (
        <div className="rounded-xl border border-dashed border-[var(--border-subtle)] bg-[var(--bg-surface)] p-14 text-center">
          <BarChart3 className="mx-auto h-8 w-8 text-[var(--text-muted)]" />
          <p className="mt-3 text-base font-semibold text-[var(--text-primary)]">
            No completed mock exams to analyze yet
          </p>
          <p className="mt-1 text-sm text-[var(--text-muted)]">
            Finish your first timed or untimed mock test to unlock score trend charts and weak-topic diagnostics.
          </p>
        </div>
      ) : (
        <>
          {/* Summary KPI Row */}
          <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
            <div className="rounded-xl theme-card p-4 sm:p-5">
              <p className="font-mono text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                Overall Accuracy
              </p>
              <p className="mt-2 font-mono text-2xl font-bold text-[var(--accent-primary)] tabular-nums">
                {overallAccuracy}%
              </p>
              <p className="mt-1 text-xs text-[var(--text-muted)] tabular-nums">
                {totalCorrect} / {totalAnswered} correct
              </p>
            </div>
            <div className="rounded-xl theme-card p-4 sm:p-5">
              <p className="font-mono text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                CAR-66 Pass Rate
              </p>
              <p className="mt-2 font-mono text-2xl font-bold text-[var(--text-primary)] tabular-nums">
                {passRate}%
              </p>
              <p className="mt-1 text-xs text-[var(--text-muted)] tabular-nums">
                {completed.filter((s) => s.passed).length} of {completed.length} passed
              </p>
            </div>
            <div className="rounded-xl theme-card p-4 sm:p-5">
              <p className="font-mono text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                Highest Score
              </p>
              <p className="mt-2 font-mono text-2xl font-bold text-[var(--status-success)] tabular-nums">
                {bestScore}%
              </p>
              <p className="mt-1 text-xs text-[var(--text-muted)]">Personal best</p>
            </div>
            <div className="rounded-xl theme-card p-4 sm:p-5">
              <p className="font-mono text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                Completed Exams
              </p>
              <p className="mt-2 font-mono text-2xl font-bold text-[var(--accent-secondary)] tabular-nums">
                {completed.length}
              </p>
              <p className="mt-1 text-xs text-[var(--text-muted)]">Logged attempts</p>
            </div>
          </div>

          {/* Charts Split */}
          <div className="grid gap-5 lg:grid-cols-12 lg:gap-6">
            <section className="lg:col-span-7 min-w-0 rounded-xl theme-card p-4 sm:p-6">
              <h2 className="text-base font-bold text-[var(--text-primary)]">Score Trend Over Time</h2>
              <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                Dashed line indicates the 75% DGCA CAR-66 / EASA Part-66 pass benchmark.
              </p>
              <div className="mt-5 h-52 sm:h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={trendData} margin={{ top: 10, right: 12, left: -16, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--chart-grid)" />
                    <XAxis dataKey="attempt" tick={{ fontSize: 11, fill: 'var(--chart-axis)' }} />
                    <YAxis domain={[0, 100]} tick={{ fontSize: 11, fill: 'var(--chart-axis)' }} unit="%" />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: 'var(--bg-surface)',
                        borderColor: 'var(--border-strong)',
                        color: 'var(--text-primary)',
                        borderRadius: '0.5rem',
                        fontSize: '12px',
                      }}
                      formatter={(val: unknown) => [`${val}%`, 'Score']}
                      labelFormatter={(_label, payload) =>
                        payload?.[0]?.payload?.label || ''
                      }
                    />
                    <ReferenceLine y={75} stroke="var(--status-success)" strokeDasharray="4 4" />
                    <Area
                      type="monotone"
                      dataKey="score"
                      stroke="var(--accent-primary)"
                      strokeWidth={2.5}
                      fill="var(--chart-fill)"
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </section>

            <section className="lg:col-span-5 min-w-0 rounded-xl theme-card p-4 sm:p-6">
              <h2 className="text-base font-bold text-[var(--text-primary)]">Topics to Focus On</h2>
              <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                Weak areas across completed attempts. Darker cells indicate lower accuracy.
              </p>
              <div className="mt-4 flex flex-wrap gap-2" aria-label="Topic accuracy heatmap">
                {topicAccuracyData.map((item) => (
                  <div
                    key={item.topic}
                    title={`${item.topic}: ${item.accuracy}% accuracy across ${item.total} questions`}
                    className="min-w-[112px] flex-1 rounded-lg border px-3 py-2"
                    style={{
                      backgroundColor: item.accuracy < 50
                        ? 'var(--status-danger-bg)'
                        : item.accuracy < 75
                        ? 'var(--status-warn-bg)'
                        : 'var(--status-success-bg)',
                      borderColor: item.accuracy < 50
                        ? 'var(--status-danger-border)'
                        : item.accuracy < 75
                        ? 'var(--status-warn-border)'
                        : 'var(--status-success-border)',
                    }}
                  >
                    <p className="truncate text-xs font-semibold text-[var(--text-primary)]">{item.topic}</p>
                    <p className="mt-1 font-mono text-sm font-bold tabular-nums text-[var(--text-primary)]">{item.accuracy}%</p>
                  </div>
                ))}
              </div>
              <div className="mt-5 h-52 sm:h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={topicAccuracyData}
                    layout="vertical"
                    margin={{ top: 4, right: 12, left: 4, bottom: 0 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--chart-grid)" horizontal={false} />
                    <XAxis type="number" domain={[0, 100]} tick={{ fontSize: 11, fill: 'var(--chart-axis)' }} unit="%" />
                    <YAxis
                      type="category"
                      dataKey="topic"
                      width={96}
                      tick={{ fontSize: 11, fill: 'var(--text-secondary)' }}
                    />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: 'var(--bg-surface)',
                        borderColor: 'var(--border-strong)',
                        color: 'var(--text-primary)',
                        borderRadius: '0.5rem',
                        fontSize: '12px',
                      }}
                      formatter={(val: unknown) => [`${val}%`, 'Accuracy']}
                    />
                    <Bar dataKey="accuracy" fill="var(--accent-secondary)" radius={[0, 4, 4, 0]} barSize={16} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </section>
          </div>

          {/* Exam History: Mobile Touch Cards (<768px) + Full Table (>=768px iPad & Laptop) */}
          <section className="rounded-xl theme-card overflow-hidden">
            <div className="border-b border-[var(--border-muted)] px-4 sm:px-6 py-4">
              <h2 className="text-base font-bold text-[var(--text-primary)]">Completed Exam History</h2>
            </div>

            {/* Mobile Touch Cards (iPhone 14 <768px) */}
            <div className="md:hidden divide-y divide-[var(--border-muted)]">
              {[...completed].reverse().map((s) => (
                <div key={s.id} className="p-4 space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <p className="font-mono text-[11px] font-bold text-[var(--accent-primary)]">
                        {s.moduleCode}
                      </p>
                      <h3 className="mt-0.5 text-sm font-bold text-[var(--text-primary)] leading-snug">
                        {s.title}
                      </h3>
                      <p className="mt-0.5 text-[11px] text-[var(--text-muted)]">
                        {new Date(s.updatedAt).toLocaleString()}
                      </p>
                    </div>
                    <div className="text-right shrink-0">
                      <p className="font-mono text-lg font-extrabold text-[var(--text-primary)] tabular-nums">
                        {s.scorePercent}%
                      </p>
                      <p className="font-mono text-[11px] text-[var(--text-muted)] tabular-nums">
                        {s.correctCount}/{s.questionIds.length}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-1">
                    {s.passed ? (
                      <span className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--status-success)]">
                        <CheckCircle2 className="h-4 w-4" />
                        <span>Pass</span>
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--status-danger)]">
                        <XCircle className="h-4 w-4" />
                        <span>Fail</span>
                      </span>
                    )}

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => onInspectSession(s)}
                        className="min-h-[42px] rounded-lg theme-btn-outline px-3.5 py-2 text-xs font-semibold cursor-pointer"
                      >
                        Review Exam
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteSession(s.id)}
                        aria-label="Delete attempt"
                        className="flex min-h-[42px] min-w-[42px] items-center justify-center rounded-lg border border-[var(--border-muted)] text-[var(--text-muted)] hover:border-[var(--status-danger-border)] hover:bg-[var(--status-danger-bg)] hover:text-[var(--status-danger)] cursor-pointer"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>

            {/* Full Data Table (iPad 11" & Laptop >=768px) */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-[var(--border-muted)] bg-[var(--bg-surface-2)] font-mono text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                  <tr>
                    <th className="px-6 py-3">Exam</th>
                    <th className="px-4 py-3">Module</th>
                    <th className="px-4 py-3 text-right">Correct</th>
                    <th className="px-4 py-3 text-right">Score</th>
                    <th className="px-4 py-3">Result</th>
                    <th className="px-6 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-muted)]">
                  {[...completed].reverse().map((s) => (
                    <tr key={s.id} className="hover:bg-[var(--bg-surface-hover)] transition-colors">
                      <td className="px-6 py-3.5 font-semibold text-[var(--text-primary)]">
                        <div>{s.title}</div>
                        <div className="text-xs font-normal text-[var(--text-muted)]">
                          {new Date(s.updatedAt).toLocaleString()}
                        </div>
                      </td>
                      <td className="px-4 py-3.5 font-mono text-xs text-[var(--accent-primary)]">
                        {s.moduleCode}
                      </td>
                      <td className="px-4 py-3.5 text-right font-mono text-xs text-[var(--text-secondary)] tabular-nums">
                        {s.correctCount}/{s.questionIds.length}
                      </td>
                      <td className="px-4 py-3.5 text-right font-mono text-sm font-bold text-[var(--text-primary)] tabular-nums">
                        {s.scorePercent}%
                      </td>
                      <td className="px-4 py-3.5">
                        {s.passed ? (
                          <span className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--status-success)]">
                            <CheckCircle2 className="h-4 w-4" />
                            <span>Pass</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--status-danger)]">
                            <XCircle className="h-4 w-4" />
                            <span>Fail</span>
                          </span>
                        )}
                      </td>
                      <td className="px-6 py-3.5 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => onInspectSession(s)}
                          className="text-xs font-semibold text-[var(--accent-primary)] hover:underline mr-3 cursor-pointer"
                        >
                          Review
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteSession(s.id)}
                          aria-label="Delete attempt"
                          className="inline-flex align-middle rounded p-1 text-[var(--text-muted)] hover:bg-[var(--status-danger-bg)] hover:text-[var(--status-danger)] cursor-pointer"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}
    </div>
  );
};
