'use client';

import { useEffect, useState } from 'react';
import { useLanguage } from '@/lib/i18n';
import { tasksApi } from '@/lib/api';
import { Task } from '@/types';
import TaskCard from '@/components/TaskCard';
import { Card, CardContent } from '@/components/ui/card';
import { Loader2 } from 'lucide-react';

import { formatCairoDate } from '@/lib/dateUtils';
import { sortActiveTasks } from '@/lib/taskSortUtils';

export default function DailyTasksPage() {
  const { t, locale } = useLanguage();
  const [tasks, setTasks] = useState<Task[]>([]);
  const [loading, setLoading] = useState(true);

  const loadDailyTasks = () => {
    tasksApi.daily()
      .then(data => setTasks(data.tasks))
      .catch(console.error)
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    loadDailyTasks();
  }, []);

  const today = formatCairoDate(new Date(), locale, {
    weekday: 'long', year: 'numeric', month: 'long', day: 'numeric',
  });

  const completedCount = tasks.filter(t => t.status === 'completed').length;
  const progress = tasks.length > 0 ? Math.round((completedCount / tasks.length) * 100) : 0;

  return (
    <div className="page-container fade-in pb-12">
      {/* Banner */}
      <div className="flex items-center justify-between gap-4 p-5 mb-6 rounded-[14px] bg-[#0F172A] dark:bg-[#111827] border border-[#0F172A] dark:border-[#1D61E7]/40 text-white shadow-xs">
        <div className="text-start">
          <div className="text-xl font-semibold tracking-tight">{t('daily.todaysSchedule')}</div>
          <div className="text-xs text-slate-300 mt-1">{today}</div>
        </div>
        <div className="text-end shrink-0">
          <div className="text-3xl font-bold leading-none text-[#FFD200] tabular-nums">{tasks.length}</div>
          <div className="text-[11px] font-medium text-slate-300 mt-1">
            {t('daily.tasksDueToday', { count: tasks.length })}
          </div>
        </div>
      </div>

      {/* Progress Bar */}
      {tasks.length > 0 && (
        <Card className="mb-6">
          <CardContent className="pt-5">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">{t('daily.dailyProgress')}</span>
              <span className="text-xs font-semibold text-[#1D61E7] dark:text-[#60a5fa] bg-[#1D61E7]/10 px-2.5 py-0.5 rounded-full border border-[#1D61E7]/20 tabular-nums">
                {t('daily.completedCount', { completedCount, total: tasks.length })}
              </span>
            </div>
            <div className="h-2 bg-muted rounded-full overflow-hidden">
              <div
                className="h-full bg-[#1D61E7] rounded-full transition-all duration-500"
                style={{ width: `${progress}%` }}
              />
            </div>
            <div className="text-xs text-muted-foreground mt-2 font-medium">
              {progress === 100 ? t('daily.outstanding') : t('daily.progressPercent', { progress })}
            </div>
          </CardContent>
        </Card>
      )}

      {/* Tasks */}
      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-6">
          {[...Array(3)].map((_, i) => (
            <Card key={i} className="animate-pulse">
              <CardContent className="pt-6">
                <div className="h-4 bg-muted rounded w-2/3 mb-3" />
                <div className="h-3 bg-muted rounded w-full mb-2" />
                <div className="h-3 bg-muted rounded w-1/2" />
              </CardContent>
            </Card>
          ))}
        </div>
      ) : tasks.length > 0 ? (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-6 animate-fade-in">
          {sortActiveTasks(tasks).map(task => (
            <TaskCard 
              key={task.id} 
              task={task} 
              onTaskUpdated={loadDailyTasks}
              onTaskDeleted={loadDailyTasks}
            />
          ))}
        </div>
      ) : (
        <Card className="border-dashed py-16 text-center max-w-md mx-auto mt-4">
          <CardContent className="flex flex-col items-center">
            <div className="size-12 rounded-full bg-muted flex items-center justify-center text-xl mb-3">🎉</div>
            <h3 className="font-semibold text-base mb-1">{t('daily.noDailyTasks')}</h3>
            <p className="text-xs text-muted-foreground max-w-xs leading-relaxed">
              {t('daily.clearScheduleDesc')}
            </p>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
