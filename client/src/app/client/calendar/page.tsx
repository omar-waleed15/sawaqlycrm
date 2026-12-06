'use client';

import { useEffect, useState, useMemo } from 'react';
import { request } from '@/lib/api';
import { Client, ClientContentPlan, ContentItem } from '@/types';
import { useLanguage } from '@/lib/i18n';
import { getCairoDateString } from '@/lib/dateUtils';
import { ChevronLeft, ChevronRight, Loader2, ExternalLink, Calendar as CalendarIcon, Megaphone, X } from 'lucide-react';

interface PortalData {
  client: Client;
  contentPlans: ClientContentPlan[];
  contents: ContentItem[];
}

const TYPE_STYLES: Record<string, string> = {
  post: 'bg-[#0c2411] border-[#1b3d22] text-[#4ade80]',
  reel: 'bg-[#082430] border-[#153e4f] text-[#22d3ee]',
  story: 'bg-[#200a35] border-[#3b1c55] text-[#c084fc]',
  photo: 'bg-[#321e06] border-[#58390c] text-[#fbbf24]',
};

const STATUS_STYLES: Record<string, string> = {
  published: 'bg-[#0c2411] border-[#1b3d22] text-[#4ade80]',
  approved: 'bg-[#1D61E7]/10 border-[#1D61E7]/30 text-[#60a5fa]',
  draft: 'bg-slate-100 border-slate-200 text-slate-600 dark:bg-slate-800 dark:border-slate-700 dark:text-slate-300',
};

export default function ClientPortalCalendarPage() {
  const { t, locale } = useLanguage();
  const [data, setData] = useState<PortalData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  
  const [calendarMonth, setCalendarMonth] = useState({
    year: new Date().getFullYear(),
    month: new Date().getMonth(),
  });

  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const [isModalOpen, setIsModalOpen] = useState(false);

  useEffect(() => {
    request<PortalData>('/clients/portal/data')
      .then((res: PortalData) => setData(res))
      .catch((err: any) => setError(err.message || 'Failed to load calendar schedule'))
      .finally(() => setLoading(false));
  }, []);

  const client = data?.client;
  const plans = useMemo(() => data?.contentPlans || [], [data]);
  const contents = useMemo(() => data?.contents || [], [data]);

  const clientToUse = client || null;

  const plansToUse = useMemo(() => {
    return [...(contents || []), ...(plans || [])];
  }, [contents, plans]);

  const virtualSlots = useMemo(() => {
    const slots: any[] = [];
    if (!clientToUse || !clientToUse.deliverables_schedule) return slots;

    const schedule = clientToUse.deliverables_schedule;
    let scheduleObj: any = {};
    if (typeof schedule === 'string') {
      try {
        scheduleObj = JSON.parse(schedule);
      } catch {
        scheduleObj = {};
      }
    } else {
      scheduleObj = schedule;
    }

    const types = ['posts', 'reels', 'stories', 'photos'] as const;
    const typeLabelMap: Record<string, string> = {
      posts: locale === 'ar' ? 'منشور' : 'Post',
      reels: locale === 'ar' ? 'ريل' : 'Reel',
      stories: locale === 'ar' ? 'ستوري' : 'Story',
      photos: locale === 'ar' ? 'صورة' : 'Photo',
    };
    const typeKeyMap: Record<string, string> = {
      posts: 'post',
      reels: 'reel',
      stories: 'story',
      photos: 'photo',
    };

    types.forEach(tKey => {
      const dates = (scheduleObj && scheduleObj[tKey]) || [];
      dates.forEach((dateStr: string, idx: number) => {
        if (!dateStr) return;
        
        const typeKey = typeKeyMap[tKey];
        const targetDateStr = getCairoDateString(dateStr);
        
        const matchingContents = contents
          .filter(c => 
            c.scheduled_date && 
            getCairoDateString(c.scheduled_date) === targetDateStr && 
            (c.content_type || '').toLowerCase().includes(typeKey)
          )
          .sort((a, b) => new Date(a.created_at || '').getTime() - new Date(b.created_at || '').getTime());

        const matchingPlans = plansToUse
          .filter(p => 
            p.scheduled_date && 
            getCairoDateString(p.scheduled_date) === targetDateStr && 
            (p.content_type || '').toLowerCase().includes(typeKey)
          )
          .sort((a, b) => new Date(a.created_at || '').getTime() - new Date(b.created_at || '').getTime());

        if (idx < matchingContents.length) {
          const matchedContent = matchingContents[idx];
          slots.push({
            id: matchedContent.id,
            title: matchedContent.title || matchedContent.caption || `Slot • ${typeLabelMap[tKey]}`,
            content_type: typeKey,
            scheduled_date: dateStr,
            isTargetSlot: true,
            isFilled: true,
            content: matchedContent,
          });
        } else if (idx < matchingPlans.length) {
          const matchedPlan = matchingPlans[idx];
          slots.push({
            id: matchedPlan.id,
            title: matchedPlan.title,
            content_type: typeKey,
            status: (matchedPlan as any).status,
            scheduled_date: dateStr,
            isTargetSlot: true,
            isFilled: true,
            plan: matchedPlan,
          });
        } else {
          slots.push({
            id: `target-${tKey}-${idx}`,
            title: `Slot • ${typeLabelMap[tKey]}`,
            content_type: typeKey,
            status: 'target_outline',
            scheduled_date: dateStr,
            isTargetSlot: true,
            isFilled: false,
          });
        }
      });
    });

    return slots;
  }, [clientToUse, plansToUse, contents]);

  const allCalendarItems = useMemo(() => {
    const filledPlanIds = virtualSlots
      .filter(slot => slot.isFilled && (slot.plan || slot.content))
      .map(slot => slot.plan?.id || slot.content?.id);

    const unfilledPlans = plansToUse.filter(p => !filledPlanIds.includes(p.id));
    const combined = [...unfilledPlans, ...virtualSlots];

    return Array.from(new Map(combined.map(item => [item.id, item])).values());
  }, [plansToUse, virtualSlots]);

  const scheduledPlans = useMemo(() => {
    return allCalendarItems.filter(p => !!p.scheduled_date);
  }, [allCalendarItems]);

  const plansByDate = useMemo(() => {
    const map = new Map<string, any[]>();
    scheduledPlans.forEach(plan => {
      if (plan.scheduled_date) {
        const key = getCairoDateString(plan.scheduled_date);
        if (!map.has(key)) map.set(key, []);
        map.get(key)!.push(plan);
      }
    });
    return map;
  }, [scheduledPlans]);

  const calendarDays = useMemo(() => {
    const { year, month } = calendarMonth;
    const firstDayIndex = new Date(year, month, 1).getDay();
    const totalDays = new Date(year, month + 1, 0).getDate();
    
    const days: (number | null)[] = [];
    for (let i = 0; i < firstDayIndex; i++) {
      days.push(null);
    }
    for (let i = 1; i <= totalDays; i++) {
      days.push(i);
    }
    return days;
  }, [calendarMonth]);

  const monthLabel = useMemo(() => {
    return new Date(calendarMonth.year, calendarMonth.month).toLocaleDateString(locale === 'ar' ? 'ar-EG' : 'en-US', {
      month: 'long',
      year: 'numeric',
    });
  }, [calendarMonth, locale]);

  const dayNames = locale === 'ar'
    ? ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت']
    : ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

  const selectedDatePlans = useMemo(() => {
    if (!selectedDate) return [];
    return plansByDate.get(selectedDate) || [];
  }, [selectedDate, plansByDate]);

  const handlePrevMonth = () => {
    setCalendarMonth(prev => {
      const d = new Date(prev.year, prev.month - 1);
      return { year: d.getFullYear(), month: d.getMonth() };
    });
  };

  const handleNextMonth = () => {
    setCalendarMonth(prev => {
      const d = new Date(prev.year, prev.month + 1);
      return { year: d.getFullYear(), month: d.getMonth() };
    });
  };

  const formatFullDateStr = (dateStr: string) => {
    return new Date(dateStr + 'T00:00:00').toLocaleDateString(locale === 'ar' ? 'ar-EG' : 'en-US', {
      weekday: 'long',
      month: 'long',
      day: 'numeric',
      year: 'numeric',
    });
  };

  if (loading) {
    return (
      <div className="flex justify-center items-center py-20">
        <Loader2 className="size-6 animate-spin text-[#1D61E7]" />
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800/60 text-rose-700 dark:text-rose-300 text-xs font-medium px-4 py-3 rounded-[12px] max-w-md mx-auto">
        {error || 'Failed to load calendar'}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6 text-foreground text-start font-sans" dir={locale === 'ar' ? 'rtl' : 'ltr'}>

      {/* Header */}
      <div className="border-b border-border pb-5">
        <h1 className="text-2xl font-bold tracking-tight text-foreground">{t('portal.editorialCalendar')}</h1>
        <p className="text-sm text-muted-foreground mt-1 text-start">{t('portal.editorialCalendarDesc')}</p>
      </div>

      {/* Calendar Card */}
      <div className="border border-border bg-card w-full p-5 rounded-[14px] shadow-[0_1px_3px_rgba(15,23,42,0.03)]">
        <div className="flex items-center justify-between mb-6" dir="ltr">
          <button
            onClick={handlePrevMonth}
            className="p-1.5 border border-border bg-muted/40 hover:bg-muted text-foreground rounded-full transition-colors"
          >
            <ChevronLeft className="size-4" />
          </button>
          <h4 className="text-sm font-bold text-foreground">{monthLabel}</h4>
          <button
            onClick={handleNextMonth}
            className="p-1.5 border border-border bg-muted/40 hover:bg-muted text-foreground rounded-full transition-colors"
          >
            <ChevronRight className="size-4" />
          </button>
        </div>

        {/* Day headers */}
        <div className="grid grid-cols-7 gap-1 mb-2">
          {dayNames.map(d => (
            <div key={d} className="text-center text-xs font-semibold text-muted-foreground py-1">
              {d}
            </div>
          ))}
        </div>

        {/* Grid cells */}
        <div className="grid grid-cols-7 gap-[1px] bg-border border border-border rounded-[12px] overflow-hidden">
          {calendarDays.map((day, idx) => {
            if (day === null) return <div key={`pad-${idx}`} className="bg-muted/30 min-h-[95px]" />;
            
            const dateStr = `${calendarMonth.year}-${String(calendarMonth.month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
            const dayPlans = plansByDate.get(dateStr) || [];
            const isSelected = selectedDate === dateStr;
            const today = new Date();
            const isToday = today.getFullYear() === calendarMonth.year && today.getMonth() === calendarMonth.month && today.getDate() === day;

            const displayPlans = dayPlans.slice(0, 2);
            const totalItems = displayPlans.length;
            const hasMore = dayPlans.length > totalItems;
            const extraCount = dayPlans.length - totalItems;

            return (
              <div
                key={dateStr}
                onClick={() => {
                  setSelectedDate(dateStr);
                  setIsModalOpen(true);
                }}
                className={`min-h-[95px] p-2 flex flex-col bg-card hover:bg-muted/30 cursor-pointer select-none transition-colors text-start ${
                  isSelected
                    ? 'ring-2 ring-inset ring-[#1D61E7]'
                    : isToday
                    ? 'ring-2 ring-inset ring-[#FFD200] bg-[#FFD200]/5'
                    : ''
                }`}
              >
                <div className="flex items-center justify-between mb-1.5">
                  <span className={`text-xs font-semibold tabular-nums flex items-center justify-center size-6 rounded-full ${
                    isToday ? 'bg-[#1D61E7] text-white font-bold' : 'text-muted-foreground'
                  }`}>
                    {day}
                  </span>
                </div>

                <div className="flex flex-col gap-1 overflow-hidden flex-1 pb-1">
                  {displayPlans.map((plan, pIdx) => {
                    const isUnfilledTarget = plan.status === 'target_outline';
                    return (
                      <div
                        key={`${plan.id}-${pIdx}`}
                        className={`text-[10px] font-semibold px-1.5 py-0.5 border truncate flex items-center gap-1 rounded-md ${
                          isUnfilledTarget
                            ? 'bg-muted/60 border-dashed border-border text-muted-foreground'
                            : plan.status === 'published'
                            ? 'bg-emerald-50 border-emerald-200 text-emerald-700 dark:bg-emerald-950/40 dark:border-emerald-800/50 dark:text-emerald-300'
                            : 'bg-[#1D61E7]/10 border-[#1D61E7]/25 text-[#1D61E7] dark:text-[#60a5fa]'
                        }`}
                        title={plan.title}
                      >
                        <span className="shrink-0">{isUnfilledTarget ? '○' : '●'}</span>
                        <span>{plan.title}</span>
                      </div>
                    );
                  })}

                  {hasMore && (
                    <div className="text-[10px] font-semibold text-muted-foreground text-center mt-auto bg-muted/60 py-0.5 border border-dashed border-border rounded-md">
                      +{extraCount} {locale === 'ar' ? 'المزيد' : 'more'}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Handcrafted Custom Modal Popup */}
      {isModalOpen && selectedDate && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 font-sans" dir={locale === 'ar' ? 'rtl' : 'ltr'}>
          <div className="w-full max-w-[440px] border border-border bg-card p-6 shadow-2xl flex flex-col gap-5 text-foreground max-h-[85vh] rounded-[16px] text-start">

            {/* Modal Header */}
            <div className="flex items-center justify-between border-b border-border pb-3 text-start">
              <div className="space-y-0.5">
                <span className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider">{t('portal.selectedDate')}</span>
                <h3 className="text-sm font-bold text-foreground">{formatFullDateStr(selectedDate)}</h3>
              </div>
              <button
                onClick={() => setIsModalOpen(false)}
                className="h-7 w-7 flex items-center justify-center border border-border hover:bg-muted text-muted-foreground hover:text-foreground transition-colors bg-muted/40 rounded-lg"
              >
                <X className="size-4" />
              </button>
            </div>

            {/* Modal Content Scroll Area */}
            <div className="flex flex-col gap-5 overflow-y-auto pr-1">
              
              {/* Target Outline Slots */}
              {selectedDatePlans.filter(p => p.isTargetSlot).length > 0 && (
                <div className="flex flex-col gap-2">
                  <h4 className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5 border-b border-border pb-1.5 text-start">
                    {t('portal.contentOutlines')} ({selectedDatePlans.filter(p => p.isTargetSlot).length})
                  </h4>
                  <div className="flex flex-col gap-2">
                    {selectedDatePlans
                       .filter(p => p.isTargetSlot)
                       .map(slot => (
                        <div
                          key={slot.id}
                          className={`p-3 border flex items-center justify-between gap-3 text-start rounded-[12px] ${
                            slot.isFilled ? 'border-border bg-muted/40' : 'border-dashed border-border bg-transparent'
                          }`}
                        >
                          <div className="flex-1 overflow-hidden space-y-1 text-start">
                            <h5 className="font-semibold text-xs text-foreground">{slot.title}</h5>
                            <div className="flex items-center gap-2 text-[11px] text-muted-foreground font-medium capitalize">
                              <span>{slot.content_type}</span>
                              {slot.isFilled && (
                                <>
                                  <span>•</span>
                                  <span className="text-emerald-600 dark:text-emerald-400">{t('portal.filled')}</span>
                                </>
                              )}
                            </div>
                          </div>

                          {slot.isFilled && (slot.content?.drive_link || slot.plan?.drive_link) && (
                            <a
                              href={slot.content?.drive_link || slot.plan?.drive_link}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 px-3 py-1 border border-border hover:border-[#1D61E7] bg-card text-xs font-semibold text-[#1D61E7] dark:text-[#60a5fa] transition-all rounded-lg"
                            >
                              <ExternalLink className="size-3" /> {t('portal.viewAsset')}
                            </a>
                          )}
                        </div>
                      ))}
                  </div>
                </div>
              )}

              {/* Other Scheduled Plans */}
              <div className="flex flex-col gap-2">
                <h4 className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5 border-b border-border pb-1.5 text-start">
                  <Megaphone className="size-3.5 shrink-0" /> {t('portal.scheduledPubs')} ({selectedDatePlans.filter(p => !p.isTargetSlot).length})
                </h4>
                {selectedDatePlans.filter(p => !p.isTargetSlot).length > 0 ? (
                  <div className="flex flex-col gap-2">
                    {selectedDatePlans
                      .filter(p => !p.isTargetSlot)
                      .map(plan => (
                        <div key={plan.id} className="border border-border bg-card p-4 flex flex-col gap-3 text-start rounded-[12px]">
                          <div className="flex items-center justify-between gap-2">
                            <h5 className="text-xs font-semibold text-foreground">{plan.title || 'Untitled Content'}</h5>
                            <span className={`inline-flex items-center px-2 py-0.5 border text-[10px] font-semibold capitalize rounded-full ${STATUS_STYLES[plan.status] || ''}`}>
                              {plan.status}
                            </span>
                          </div>

                          <div className="flex flex-wrap items-center gap-1.5 mt-0.5">
                            {plan.content_type && (
                              <span className={`inline-flex items-center px-2 py-0.5 border text-[10px] font-semibold capitalize rounded-md ${TYPE_STYLES[plan.content_type] || 'border-border text-muted-foreground'}`}>
                                {plan.content_type}
                              </span>
                            )}
                            {plan.platform && (
                              <span className="inline-flex items-center px-2 py-0.5 border border-[#1D61E7]/20 bg-[#1D61E7]/10 text-[10px] font-semibold capitalize rounded-md text-[#1D61E7] dark:text-[#60a5fa]">
                                {plan.platform}
                              </span>
                            )}
                          </div>

                          {plan.caption && (
                            <p className="text-xs text-muted-foreground mt-1 leading-relaxed bg-muted/40 p-2.5 border border-border rounded-[10px] whitespace-pre-wrap">
                              {plan.caption}
                            </p>
                          )}

                          {plan.sound && (
                            <p className="text-[11px] text-muted-foreground flex items-center gap-1">
                              <span>🎵</span> <span className="truncate">{plan.sound}</span>
                            </p>
                          )}

                          {plan.media_urls && plan.media_urls.length > 0 && (
                            <div className="flex gap-1.5 overflow-x-auto mt-1 py-1">
                              {plan.media_urls.map((url: string, index: number) => {
                                const isVideo = url.toLowerCase().endsWith('.mp4') || url.includes('/video/');
                                return (
                                  <a key={index} href={url} target="_blank" rel="noopener noreferrer" className="size-12 shrink-0 rounded-lg overflow-hidden border border-border bg-slate-900 flex items-center justify-center relative hover:opacity-85 transition-opacity">
                                    {isVideo ? (
                                      <span className="text-[9px] text-white font-bold">VIDEO</span>
                                    ) : (
                                      <img src={url} alt="" className="size-full object-cover" />
                                    )}
                                  </a>
                                );
                              })}
                            </div>
                          )}

                          {plan.drive_link && (
                            <a
                              href={plan.drive_link}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="flex items-center gap-1 text-xs font-semibold text-[#1D61E7] dark:text-[#60a5fa] hover:underline mt-1 w-fit transition-colors"
                            >
                              <ExternalLink className="size-3" /> {t('portal.viewAsset')}
                            </a>
                          )}
                        </div>
                      ))}
                  </div>
                ) : (
                  <p className="text-xs text-muted-foreground py-2 text-start italic">
                    {t('portal.noPubs')}
                  </p>
                )}
              </div>

            </div>

          </div>
        </div>
      )}

    </div>
  );
}
