'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useAuth } from '@/lib/auth';
import { useLanguage } from '@/lib/i18n';
import { closedClientsApi, reportsApi } from '@/lib/api';
import {
  AssembledCustomReport,
  Client,
  CustomReportCatalog,
  CustomReportConfig,
  CustomReportExportFormat,
  CustomReportManualMetric,
  CustomReportSectionId,
  OutstandMetricDef,
  SavedCustomReport,
} from '@/types';
import { SocialAvatar, PlatformBadge } from '@/components/social/SocialPlatformUi';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  Download,
  FileSpreadsheet,
  FileText,
  FileDown,
  Printer,
  FileCode2,
  Loader2,
  RefreshCw,
  Save,
  BookmarkPlus,
  Search,
  ChevronDown,
  ChevronUp,
  Plus,
  Trash2,
  ExternalLink,
  CheckSquare,
  Square,
  SlidersHorizontal,
  Eye,
  History,
  FolderOpen,
} from 'lucide-react';

interface CustomReportBuilderProps {
  fixedClientId?: string;
  fixedClientName?: string;
  onReportSaved?: () => void;
}

type DateMode = 'month' | '30d' | '7d' | '90d' | 'custom';

function computeDatesFromMode(
  mode: DateMode,
  monthStr: string,
  customSince: string,
  customUntil: string
): { since: string; until: string; reportMonth?: string } {
  const now = new Date();
  if (mode === 'month' && /^\d{4}-\d{2}$/.test(monthStr)) {
    const [y, m] = monthStr.split('-').map(Number);
    const start = new Date(Date.UTC(y, m - 1, 1, 0, 0, 0, 0));
    const lastDay = new Date(Date.UTC(y, m, 0, 23, 59, 59, 999));
    const effectiveEnd = lastDay > now ? now : lastDay;
    return {
      since: start.toISOString(),
      until: effectiveEnd.toISOString(),
      reportMonth: monthStr,
    };
  }
  if (mode === 'custom' && customSince && customUntil) {
    return {
      since: new Date(customSince + 'T00:00:00Z').toISOString(),
      until: new Date(customUntil + 'T23:59:59Z').toISOString(),
      reportMonth: customUntil.slice(0, 7),
    };
  }
  const days = mode === '7d' ? 7 : mode === '90d' ? 90 : 30;
  const start = new Date(now.getTime() - days * 24 * 60 * 60 * 1000);
  return {
    since: start.toISOString(),
    until: now.toISOString(),
    reportMonth: now.toISOString().slice(0, 7),
  };
}

function formatLiveBadgeValue(value: number | null | undefined, def: OutstandMetricDef): string {
  if (value === null || value === undefined || Number.isNaN(Number(value))) return '0';
  const n = Number(value);
  if (def.format === 'signed_percent') return `${n > 0 ? '+' : ''}${Math.round(n * 100) / 100}%`;
  if (def.format === 'percent') return `${Math.round(n * 100) / 100}%`;
  if (def.format === 'signed_number') return `${n > 0 ? '+' : ''}${n.toLocaleString()}`;
  if (def.format === 'duration_ms') {
    const s = Math.round(n / 1000);
    if (s <= 0) return '0s';
    const m = Math.floor(s / 60);
    return m > 0 ? `${m}m ${s % 60}s` : `${s}s`;
  }
  return n.toLocaleString();
}

/** A saved report's period date as e.g. "Nov 1, 2026" (or Arabic), not a raw ISO string. */
function formatPeriodDate(iso: string, locale: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString(locale === 'ar' ? 'ar-EG' : 'en-US', { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC' });
}

export default function CustomReportBuilder({
  fixedClientId,
  fixedClientName,
  onReportSaved,
}: CustomReportBuilderProps) {
  const { user } = useAuth();
  const { t, locale } = useLanguage();
  const isUiAr = locale === 'ar';

  const canSave = Boolean(
    user && ['owner', 'team_leader', 'account_manager', 'content_creator'].includes(user.role)
  );

  // Catalog + Clients + Saved Reports
  const [catalog, setCatalog] = useState<CustomReportCatalog | null>(null);
  const [clients, setClients] = useState<Client[]>([]);
  const [selectedClientId, setSelectedClientId] = useState<string>(fixedClientId || '');
  const [savedReports, setSavedReports] = useState<SavedCustomReport[]>([]);
  const [tableWarning, setTableWarning] = useState<string | null>(null);

  // Scope & Builder Configuration
  const [reportTitle, setReportTitle] = useState('');
  const [dateMode, setDateMode] = useState<DateMode>('month');
  const [monthStr, setMonthStr] = useState(() => new Date().toISOString().slice(0, 7));
  const [customSince, setCustomSince] = useState(() =>
    new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10)
  );
  const [customUntil, setCustomUntil] = useState(() => new Date().toISOString().slice(0, 10));
  const [reportLang, setReportLang] = useState<'en' | 'ar'>(isUiAr ? 'ar' : 'en');
  const [showLogo, setShowLogo] = useState(true);
  const [preparedBy, setPreparedBy] = useState('');

  const [selectedAccountIds, setSelectedAccountIds] = useState<string[]>([]);
  const [selectedMetrics, setSelectedMetrics] = useState<string[]>([]);
  const [selectedSections, setSelectedSections] = useState<CustomReportSectionId[]>([
    'selectedMetrics',
    'deliverables',
    'platformBreakdown',
    'topPosts',
    'notes',
  ]);

  const [topPostsLimit, setTopPostsLimit] = useState<number>(5);
  const [topPostsSortBy, setTopPostsSortBy] = useState<
    'views' | 'reach' | 'engagements' | 'engagement_rate' | 'shares_saves' | 'watch_time'
  >('views');
  const [momMonths, setMomMonths] = useState<number>(6);
  const [demoBreakdowns, setDemoBreakdowns] = useState<Array<'country' | 'city' | 'age' | 'gender'>>([
    'country',
    'city',
    'age',
    'gender',
  ]);
  const [manualMetrics, setManualMetrics] = useState<CustomReportManualMetric[]>([
    { label: 'Ad Spend', value: '' },
    { label: 'ROAS', value: '' },
  ]);
  const [notes, setNotes] = useState('');

  // Picker UI State
  const [metricSearch, setMetricSearch] = useState('');
  const [openCategories, setOpenCategories] = useState<Record<string, boolean>>({
    audience: true,
    reach: true,
    engagement: true,
    video: false,
    stories: false,
    output: false,
    inbox: false,
  });
  const [rightView, setRightView] = useState<'preview' | 'saved'>('preview');

  // Preview + Action State
  const [preview, setPreview] = useState<AssembledCustomReport | null>(null);
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [syncingLive, setSyncingLive] = useState(false);
  const [savingReport, setSavingReport] = useState(false);
  const [exportingFormat, setExportingFormat] = useState<CustomReportExportFormat | null>(null);
  const [actionBanner, setActionBanner] = useState<{ type: 'success' | 'error'; msg: string } | null>(null);

  // Sync clientId prop if fixedClientId changes
  useEffect(() => {
    if (!fixedClientId) return;
    const timer = setTimeout(() => {
      setSelectedClientId(fixedClientId);
    }, 0);
    return () => clearTimeout(timer);
  }, [fixedClientId]);

  // Load catalog + clients (when global)
  useEffect(() => {
    let active = true;
    const timer = setTimeout(() => {
      Promise.all([
        reportsApi.getCustomCatalog().catch(() => null),
        fixedClientId ? Promise.resolve({ clients: [] as Client[] }) : closedClientsApi.list().catch(() => ({ clients: [] as Client[] })),
      ]).then(([catRes, clientsRes]) => {
        if (!active) return;
        if (catRes) {
          setCatalog(catRes);
          const defaultPreset = catRes.presets?.[0];
          if (defaultPreset) {
            setSelectedMetrics(defaultPreset.selectedMetrics);
            setSelectedSections(defaultPreset.sections);
          }
        }
        if (!fixedClientId && clientsRes?.clients) {
          setClients(clientsRes.clients);
          if (clientsRes.clients.length > 0) {
            setSelectedClientId((prev) => prev || clientsRes.clients[0].id);
          }
        }
      });
    }, 0);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [fixedClientId]);

  const loadSavedReports = useCallback(async (cid: string) => {
    try {
      const res = await reportsApi.listCustomReports(cid ? { clientId: cid } : undefined);
      setSavedReports(res.reports || []);
      setTableWarning(res.warning || null);
    } catch {
      /* ignore */
    }
  }, []);

  useEffect(() => {
    if (!selectedClientId) return;
    const timer = setTimeout(() => {
      void loadSavedReports(selectedClientId);
    }, 0);
    return () => clearTimeout(timer);
  }, [selectedClientId, loadSavedReports]);

  const activeClientName = useMemo(() => {
    if (fixedClientName) return fixedClientName;
    const found = clients.find((c) => c.id === selectedClientId);
    return found?.name || '';
  }, [fixedClientName, clients, selectedClientId]);

  const buildConfig = useCallback(
    (refreshFromOutstand = false): CustomReportConfig => {
      const dates = computeDatesFromMode(dateMode, monthStr, customSince, customUntil);
      return {
        clientId: selectedClientId,
        title:
          reportTitle.trim() ||
          (reportLang === 'ar'
            ? `تقرير أداء ${activeClientName || 'العميل'}`
            : `${activeClientName || 'Client'} — Performance Report`),
        lang: reportLang,
        since: dates.since,
        until: dates.until,
        reportMonth: dates.reportMonth,
        accountIds: selectedAccountIds.length > 0 ? selectedAccountIds : undefined,
        selectedMetrics,
        sections: selectedSections,
        topPostsLimit,
        topPostsSortBy,
        momMonths,
        demographicsBreakdowns: demoBreakdowns,
        demographicsLimit: 5,
        showLogo,
        preparedBy: preparedBy.trim() || undefined,
        notes: notes.trim() || undefined,
        manualMetrics: manualMetrics.filter((m) => m.label.trim() && m.value.trim()),
        refreshFromOutstand,
      };
    },
    [
      selectedClientId,
      reportTitle,
      reportLang,
      activeClientName,
      dateMode,
      monthStr,
      customSince,
      customUntil,
      selectedAccountIds,
      selectedMetrics,
      selectedSections,
      topPostsLimit,
      topPostsSortBy,
      momMonths,
      demoBreakdowns,
      showLogo,
      preparedBy,
      notes,
      manualMetrics,
    ]
  );

  const runPreview = useCallback(
    async (refreshLive = false) => {
      if (!selectedClientId) return;
      if (refreshLive) setSyncingLive(true);
      else setLoadingPreview(true);
      try {
        const res = await reportsApi.previewCustomReport(buildConfig(refreshLive));
        setPreview(res.report);
      } catch (err: unknown) {
        console.error('Preview custom report failed:', err);
      } finally {
        setLoadingPreview(false);
        setSyncingLive(false);
      }
    },
    [selectedClientId, buildConfig]
  );

  useEffect(() => {
    if (!selectedClientId || !catalog) return;
    const timer = setTimeout(() => {
      void runPreview(false);
    }, 250);
    return () => clearTimeout(timer);
  }, [selectedClientId, catalog, runPreview]);

  const toggleMetric = (id: string) => {
    setSelectedMetrics((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const toggleCategoryMetrics = (catId: string, selectAll: boolean) => {
    if (!catalog) return;
    const catMetricIds = catalog.metrics.filter((m) => m.category === catId).map((m) => m.id);
    setSelectedMetrics((prev) => {
      const set = new Set(prev);
      for (const id of catMetricIds) {
        if (selectAll) set.add(id);
        else set.delete(id);
      }
      return Array.from(set);
    });
  };

  const toggleSection = (secId: CustomReportSectionId) => {
    setSelectedSections((prev) =>
      prev.includes(secId) ? prev.filter((x) => x !== secId) : [...prev, secId]
    );
  };

  const toggleAccountScope = (accOid: string) => {
    setSelectedAccountIds((prev) =>
      prev.includes(accOid) ? prev.filter((x) => x !== accOid) : [...prev, accOid]
    );
  };

  const applyPreset = (presetId: string) => {
    const found = catalog?.presets.find((p) => p.id === presetId);
    if (!found) return;
    setSelectedMetrics(found.selectedMetrics);
    setSelectedSections(found.sections);
  };

  const handleSave = async (isTemplate: boolean) => {
    if (!selectedClientId && !isTemplate) return;
    setSavingReport(true);
    setActionBanner(null);
    try {
      const cfg = buildConfig(false);
      const customTitle = isTemplate
        ? prompt(
            isUiAr ? 'أدخل اسم القالب الجاهز:' : 'Enter preset template name:',
            cfg.title || 'Custom Template'
          )
        : cfg.title;
      if (isTemplate && !customTitle) {
        setSavingReport(false);
        return;
      }
      await reportsApi.saveCustomReport({
        config: cfg,
        title: customTitle || cfg.title,
        isTemplate,
        syncToClientPortal: !isTemplate,
      });
      await loadSavedReports(selectedClientId);
      if (!isTemplate) onReportSaved?.();
      setActionBanner({
        type: 'success',
        msg: isTemplate
          ? (isUiAr ? 'تم حفظ القالب لاستخدامه مستقبلاً.' : 'Preset template saved cleanly.')
          : (isUiAr ? 'تم حفظ التقرير بنجاح.' : 'Custom report saved cleanly.'),
      });
    } catch (err: unknown) {
      setActionBanner({
        type: 'error',
        msg: err instanceof Error ? err.message : 'Failed to save custom report',
      });
    } finally {
      setSavingReport(false);
    }
  };

  const handleExport = async (
    format: CustomReportExportFormat,
    savedReportId?: string
  ) => {
    if (exportingFormat) return;
    setExportingFormat(format);
    setActionBanner(null);
    try {
      const cfg = savedReportId ? undefined : buildConfig(false);
      if (format === 'html') {
        const html = await reportsApi.fetchCustomReportHtml({ config: cfg, savedReportId });
        const win = window.open('', '_blank', 'width=980,height=800');
        if (win) {
          win.document.open();
          win.document.write(html);
          win.document.close();
          win.focus();
          setTimeout(() => win.print(), 250);
        } else {
          await reportsApi.exportCustomReport('html', {
            config: cfg,
            savedReportId,
            fallbackFilename: `${activeClientName || 'client'}_report.html`,
          });
        }
        return;
      }

      const safeClient = (activeClientName || 'client').replace(/[^a-zA-Z0-9_-]+/g, '_');
      await reportsApi.exportCustomReport(format, {
        config: cfg,
        savedReportId,
        fallbackFilename: `${safeClient}_report.${format}`,
      });
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code;
      if (format === 'pdf' && code === 'PDF_CHROME_UNAVAILABLE') {
        try {
          const cfg = savedReportId ? undefined : buildConfig(false);
          const html = await reportsApi.fetchCustomReportHtml({ config: cfg, savedReportId });
          const win = window.open('', '_blank', 'width=980,height=800');
          if (win) {
            win.document.open();
            win.document.write(html);
            win.document.close();
            win.focus();
            setTimeout(() => win.print(), 250);
            return;
          }
        } catch {
          /* fall through to alert */
        }
      }
      setActionBanner({
        type: 'error',
        msg: err instanceof Error ? err.message : 'Export failed',
      });
    } finally {
      setExportingFormat(null);
    }
  };

  const loadIntoBuilder = (saved: SavedCustomReport) => {
    const cfg = saved.config_json;
    if (!cfg) return;
    if (!fixedClientId && (cfg.clientId || saved.client_id)) {
      setSelectedClientId(cfg.clientId || saved.client_id || '');
    }
    if (!saved.is_template) setReportTitle(saved.title);
    if (cfg.lang) setReportLang(cfg.lang);
    if (Array.isArray(cfg.selectedMetrics)) setSelectedMetrics(cfg.selectedMetrics);
    if (Array.isArray(cfg.sections)) setSelectedSections(cfg.sections);
    if (Array.isArray(cfg.accountIds)) setSelectedAccountIds(cfg.accountIds);
    else setSelectedAccountIds([]);
    if (cfg.topPostsLimit) setTopPostsLimit(cfg.topPostsLimit);
    if (cfg.topPostsSortBy) setTopPostsSortBy(cfg.topPostsSortBy);
    if (cfg.momMonths) setMomMonths(cfg.momMonths);
    if (cfg.notes !== undefined) setNotes(cfg.notes || '');
    if (Array.isArray(saved.manual_metrics_json) && saved.manual_metrics_json.length > 0) {
      setManualMetrics(saved.manual_metrics_json);
    }
    setRightView('preview');
  };

  const handleDeleteSaved = async (id: string) => {
    if (!confirm(isUiAr ? 'حذف هذا التقرير المحفوظ؟' : 'Delete this saved report?')) return;
    try {
      await reportsApi.deleteCustomReport(id);
      await loadSavedReports(selectedClientId);
    } catch (err: unknown) {
      alert(err instanceof Error ? err.message : 'Failed to delete');
    }
  };

  const filteredMetricsByCategory = useMemo(() => {
    if (!catalog) return [];
    const q = metricSearch.trim().toLowerCase();
    return catalog.categories
      .map((cat) => {
        const items = catalog.metrics.filter((m) => {
          if (m.category !== cat.id) return false;
          if (!q) return true;
          return (
            m.labelEn.toLowerCase().includes(q) ||
            m.labelAr.toLowerCase().includes(q) ||
            m.id.toLowerCase().includes(q) ||
            (m.platformHint && m.platformHint.toLowerCase().includes(q))
          );
        });
        return { ...cat, items };
      })
      .filter((cat) => cat.items.length > 0);
  }, [catalog, metricSearch]);

  return (
    <div className="space-y-5 text-start">
      {/* Top Builder Toolbar */}
      <Card className="border border-border bg-card">
        <CardContent className="p-4 sm:p-5 space-y-4">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-bold text-foreground flex items-center gap-2">
                <SlidersHorizontal className="size-4 text-[#1D61E7]" />
                {t('customReports.title')}
              </h3>
              <p className="text-xs text-muted-foreground mt-0.5">
                {t('customReports.subtitle')}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={!selectedClientId || syncingLive}
                onClick={() => runPreview(true)}
                className="h-8 text-xs gap-1.5"
              >
                <RefreshCw className={`size-3.5 ${syncingLive ? 'animate-spin text-[#1D61E7]' : ''}`} />
                <span>{syncingLive ? t('social.syncing') : t('customReports.syncOutstand')}</span>
              </Button>

              {canSave && (
                <>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={savingReport}
                    onClick={() => handleSave(true)}
                    className="h-8 text-xs gap-1.5"
                  >
                    <BookmarkPlus className="size-3.5" />
                    <span>{t('customReports.savePreset')}</span>
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    disabled={!selectedClientId || savingReport}
                    onClick={() => handleSave(false)}
                    className="h-8 text-xs gap-1.5 bg-[#1D61E7] hover:bg-[#1553c7] text-white"
                  >
                    {savingReport ? <Loader2 className="size-3.5 animate-spin" /> : <Save className="size-3.5" />}
                    <span>{t('customReports.saveReport')}</span>
                  </Button>
                </>
              )}

              <DropdownMenu>
                <DropdownMenuTrigger
                  render={
                    <Button
                      type="button"
                      size="sm"
                      disabled={!selectedClientId || Boolean(exportingFormat)}
                      className="h-8 text-xs gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold"
                    >
                      {exportingFormat ? (
                        <Loader2 className="size-3.5 animate-spin" />
                      ) : (
                        <Download className="size-3.5" />
                      )}
                      <span>{t('customReports.exportBtn')}</span>
                      <ChevronDown className="size-3" />
                    </Button>
                  }
                />
                <DropdownMenuContent align="end" className="min-w-[200px]">
                  <DropdownMenuItem onClick={() => handleExport('pdf')}>
                    <FileDown className="size-4 mr-2 rtl:ml-2 rtl:mr-0 text-rose-600" />
                    <span>{t('reports.exportPdf')} (.pdf)</span>
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={() => handleExport('docx')}>
                    <FileText className="size-4 mr-2 rtl:ml-2 rtl:mr-0 text-blue-600" />
                    <span>{t('reports.exportWord')} (.docx)</span>
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={() => handleExport('xlsx')}>
                    <FileSpreadsheet className="size-4 mr-2 rtl:ml-2 rtl:mr-0 text-emerald-600" />
                    <span>{t('reports.exportExcel')} (.xlsx)</span>
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={() => handleExport('csv')}>
                    <FileCode2 className="size-4 mr-2 rtl:ml-2 rtl:mr-0 text-amber-600" />
                    <span>CSV (.csv)</span>
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={() => handleExport('html')}>
                    <Printer className="size-4 mr-2 rtl:ml-2 rtl:mr-0 text-[#1D61E7]" />
                    <span>{isUiAr ? 'معاينة وطباعة (HTML)' : 'Print / HTML View'}</span>
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </div>

          {/* Scope & Metadata Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3 pt-2 border-t border-border/60">
            {!fixedClientId && (
              <div className="lg:col-span-3 space-y-1">
                <Label className="text-[11px] font-semibold text-muted-foreground">{t('clients.clientName')}</Label>
                <Select
                  value={selectedClientId}
                  items={Object.fromEntries(clients.map((c) => [c.id, `${c.name}${c.company ? ` (${c.company})` : ''}`]))}
                  onValueChange={(v) => { if (v) { setSelectedClientId(v); setSelectedAccountIds([]); } }}
                >
                  <SelectTrigger className="h-9 text-xs">
                    <SelectValue placeholder={t('tasks.selectClient')} />
                  </SelectTrigger>
                  <SelectContent>
                    {clients.map((c) => (
                      <SelectItem key={c.id} value={c.id}>
                        {c.name} {c.company ? `(${c.company})` : ''}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}

            <div className={fixedClientId ? 'lg:col-span-4 space-y-1' : 'lg:col-span-3 space-y-1'}>
              <Label className="text-[11px] font-semibold text-muted-foreground">{t('customReports.reportTitle')}</Label>
              <Input
                value={reportTitle}
                onChange={(e) => setReportTitle(e.target.value)}
                placeholder={`${activeClientName || 'Client'} — Performance Report`}
                className="h-9 text-xs"
              />
            </div>

            <div className="lg:col-span-2 space-y-1">
              <Label className="text-[11px] font-semibold text-muted-foreground">{t('customReports.periodMode')}</Label>
              <Select
                value={dateMode}
                items={{
                  month: t('closedClients.report.month'),
                  '30d': t('social.last30Days'),
                  '7d': t('social.last7Days'),
                  '90d': t('social.last90Days'),
                  custom: t('social.customRange'),
                }}
                onValueChange={(v) => v && setDateMode(v as DateMode)}
              >
                <SelectTrigger className="h-9 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="month">{t('closedClients.report.month')}</SelectItem>
                  <SelectItem value="30d">{t('social.last30Days')}</SelectItem>
                  <SelectItem value="7d">{t('social.last7Days')}</SelectItem>
                  <SelectItem value="90d">{t('social.last90Days')}</SelectItem>
                  <SelectItem value="custom">{t('social.customRange')}</SelectItem>
                </SelectContent>
              </Select>
            </div>

            {dateMode === 'month' && (
              <div className="lg:col-span-2 space-y-1">
                <Label className="text-[11px] font-semibold text-muted-foreground">{t('closedClients.report.month')}</Label>
                <Input
                  type="month"
                  value={monthStr}
                  onChange={(e) => setMonthStr(e.target.value)}
                  className="h-9 text-xs"
                />
              </div>
            )}

            {dateMode === 'custom' && (
              <div className="lg:col-span-3 flex items-end gap-2">
                <div className="flex-1 space-y-1">
                  <Label className="text-[11px] font-semibold text-muted-foreground">{t('customReports.since')}</Label>
                  <Input type="date" value={customSince} onChange={(e) => setCustomSince(e.target.value)} className="h-9 text-xs" />
                </div>
                <div className="flex-1 space-y-1">
                  <Label className="text-[11px] font-semibold text-muted-foreground">{t('customReports.until')}</Label>
                  <Input type="date" value={customUntil} onChange={(e) => setCustomUntil(e.target.value)} className="h-9 text-xs" />
                </div>
              </div>
            )}

            <div className="lg:col-span-2 space-y-1">
              <Label className="text-[11px] font-semibold text-muted-foreground">{t('customReports.language')}</Label>
              <Select
                value={reportLang}
                items={{ en: 'English (LTR)', ar: 'العربية (RTL)' }}
                onValueChange={(v) => v && setReportLang(v as 'en' | 'ar')}
              >
                <SelectTrigger className="h-9 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="en">English (LTR)</SelectItem>
                  <SelectItem value="ar">العربية (RTL)</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="lg:col-span-2 space-y-1">
              <Label className="text-[11px] font-semibold text-muted-foreground">{t('customReports.preparedBy')}</Label>
              <Input
                value={preparedBy}
                onChange={(e) => setPreparedBy(e.target.value)}
                placeholder={user?.name || 'Sawaqly Agency'}
                className="h-9 text-xs"
              />
            </div>
          </div>

          {/* Connected Accounts Scope Filter */}
          {preview && preview.connectedAccounts.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-border/50 text-xs">
              <span className="text-muted-foreground font-semibold">{t('customReports.channelsScope')}:</span>
              <button
                type="button"
                onClick={() => setSelectedAccountIds([])}
                className={`px-2.5 py-1 rounded-lg border text-[11px] font-semibold transition-colors cursor-pointer ${
                  selectedAccountIds.length === 0
                    ? 'bg-[#1D61E7] text-white border-[#1D61E7]'
                    : 'bg-muted/40 text-muted-foreground border-border hover:text-foreground'
                }`}
              >
                {t('common.all')} ({preview.connectedAccounts.length})
              </button>
              {preview.connectedAccounts.map((acc) => {
                const active = selectedAccountIds.includes(acc.outstand_account_id);
                return (
                  <button
                    key={acc.id}
                    type="button"
                    onClick={() => toggleAccountScope(acc.outstand_account_id)}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[11px] font-semibold transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#1D61E7]/10 text-[#1D61E7] border-[#1D61E7]/40'
                        : 'bg-muted/30 text-muted-foreground border-border hover:text-foreground'
                    }`}
                  >
                    <span className="capitalize">{acc.platform}</span>
                    <span className="truncate max-w-[120px]">{acc.account_name}</span>
                  </button>
                );
              })}
            </div>
          )}

          {actionBanner && (
            <div
              className={`rounded-lg px-3 py-2 text-xs font-medium border ${
                actionBanner.type === 'success'
                  ? 'bg-emerald-500/10 border-emerald-500/20 text-emerald-700 dark:text-emerald-300'
                  : 'bg-rose-500/10 border-rose-500/20 text-rose-700 dark:text-rose-300'
              }`}
            >
              {actionBanner.msg}
            </div>
          )}

          {tableWarning && (
            <div className="rounded-lg px-3 py-2 text-[11px] bg-amber-500/10 border border-amber-500/20 text-amber-800 dark:text-amber-200">
              {tableWarning}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Main 2-Pane Customizer & Live Preview */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        {/* LEFT PANE: Selectable Sections + All Outstand Metrics */}
        <div className="xl:col-span-5 space-y-4">
          {/* Quick Presets */}
          {catalog && (
            <Card className="border border-border bg-card">
              <CardHeader className="pb-2.5 pt-4 px-4">
                <CardTitle className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                  {t('customReports.quickPresets')}
                </CardTitle>
              </CardHeader>
              <CardContent className="px-4 pb-4 flex flex-wrap gap-1.5">
                {catalog.presets.map((p) => (
                  <Button
                    key={p.id}
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => applyPreset(p.id)}
                    className="h-7 text-[11px] px-2.5"
                  >
                    {isUiAr ? p.labelAr : p.labelEn}
                  </Button>
                ))}
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => setSelectedMetrics(catalog.allMetricIds)}
                  className="h-7 text-[11px] px-2 text-[#1D61E7]"
                >
                  {t('customReports.selectAllMetrics')}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => setSelectedMetrics([])}
                  className="h-7 text-[11px] px-2 text-muted-foreground"
                >
                  {t('customReports.clearMetrics')}
                </Button>
              </CardContent>
            </Card>
          )}

          {/* Sections Checklist */}
          {catalog && (
            <Card className="border border-border bg-card">
              <CardHeader className="pb-2.5 pt-4 px-4 border-b border-border/60">
                <CardTitle className="text-sm font-bold flex items-center justify-between">
                  <span>{t('customReports.sectionsTitle')}</span>
                  <Badge variant="outline" className="text-[10px] tabular-nums">
                    {selectedSections.length}/{catalog.sections.length}
                  </Badge>
                </CardTitle>
              </CardHeader>
              <CardContent className="p-3 space-y-1.5 max-h-[360px] overflow-y-auto">
                {catalog.sections.map((sec) => {
                  const checked = selectedSections.includes(sec.id);
                  return (
                    <div key={sec.id} className="space-y-1.5">
                      <button
                        type="button"
                        onClick={() => toggleSection(sec.id)}
                        className={`w-full flex items-start gap-2.5 p-2 rounded-lg border text-start transition-colors cursor-pointer ${
                          checked
                            ? 'bg-[#1D61E7]/5 border-[#1D61E7]/30'
                            : 'bg-transparent border-transparent hover:bg-muted/40'
                        }`}
                      >
                        {checked ? (
                          <CheckSquare className="size-4 text-[#1D61E7] shrink-0 mt-0.5" />
                        ) : (
                          <Square className="size-4 text-muted-foreground shrink-0 mt-0.5" />
                        )}
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-foreground">
                            {isUiAr ? sec.labelAr : sec.labelEn}
                          </p>
                          <p className="text-[11px] text-muted-foreground leading-snug">
                            {isUiAr ? sec.descriptionAr : sec.descriptionEn}
                          </p>
                        </div>
                      </button>

                      {/* Section-Specific Sub-Options */}
                      {checked && sec.id === 'topPosts' && (
                        <div className="pl-7 pr-2 pb-1 flex flex-wrap items-center gap-2">
                          <Select
                            value={String(topPostsLimit)}
                            items={{ '3': 'Top 3', '5': 'Top 5', '10': 'Top 10', '20': 'Top 20' }}
                            onValueChange={(v) => v && setTopPostsLimit(Number(v))}
                          >
                            <SelectTrigger className="h-7 text-[11px] w-24">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="3">Top 3</SelectItem>
                              <SelectItem value="5">Top 5</SelectItem>
                              <SelectItem value="10">Top 10</SelectItem>
                              <SelectItem value="20">Top 20</SelectItem>
                            </SelectContent>
                          </Select>
                          <Select
                            items={{
                              views: 'Sort: Views',
                              reach: 'Sort: Reach',
                              engagements: 'Sort: Engagements',
                              engagement_rate: 'Sort: ER %',
                              shares_saves: 'Sort: Shares + Saves',
                              watch_time: 'Sort: Watch Time',
                            }}
                            value={topPostsSortBy}
                            onValueChange={(v) =>
                              v &&
                              setTopPostsSortBy(
                                v as 'views' | 'reach' | 'engagements' | 'engagement_rate' | 'shares_saves' | 'watch_time'
                              )
                            }
                          >
                            <SelectTrigger className="h-7 text-[11px] flex-1 min-w-[130px]">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="views">Sort: Views</SelectItem>
                              <SelectItem value="reach">Sort: Reach</SelectItem>
                              <SelectItem value="engagements">Sort: Engagements</SelectItem>
                              <SelectItem value="engagement_rate">Sort: ER %</SelectItem>
                              <SelectItem value="shares_saves">Sort: Shares + Saves</SelectItem>
                              <SelectItem value="watch_time">Sort: Watch Time</SelectItem>
                            </SelectContent>
                          </Select>
                        </div>
                      )}

                      {checked && sec.id === 'monthlyProgress' && (
                        <div className="pl-7 pr-2 pb-1 flex items-center gap-1.5">
                          {[3, 6, 12].map((m) => (
                            <Button
                              key={m}
                              type="button"
                              size="sm"
                              variant={momMonths === m ? 'default' : 'outline'}
                              onClick={() => setMomMonths(m)}
                              className={`h-6 text-[10px] px-2 ${momMonths === m ? 'bg-[#1D61E7] text-white' : ''}`}
                            >
                              {m}M
                            </Button>
                          ))}
                        </div>
                      )}

                      {checked && sec.id === 'demographics' && (
                        <div className="pl-7 pr-2 pb-1 flex flex-wrap gap-1.5">
                          {(['country', 'city', 'age', 'gender'] as const).map((b) => {
                            const on = demoBreakdowns.includes(b);
                            return (
                              <button
                                key={b}
                                type="button"
                                onClick={() =>
                                  setDemoBreakdowns((prev) =>
                                    prev.includes(b) ? prev.filter((x) => x !== b) : [...prev, b]
                                  )
                                }
                                className={`px-2 py-0.5 rounded text-[10px] font-semibold uppercase border cursor-pointer ${
                                  on
                                    ? 'bg-[#1D61E7] text-white border-[#1D61E7]'
                                    : 'bg-muted/40 text-muted-foreground border-border'
                                }`}
                              >
                                {b}
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })}
              </CardContent>
            </Card>
          )}

          {/* Every Selectable Outstand Number */}
          {catalog && (
            <Card className="border border-border bg-card">
              <CardHeader className="pb-2.5 pt-4 px-4 border-b border-border/60 space-y-2">
                <CardTitle className="text-sm font-bold flex items-center justify-between">
                  <span>{t('customReports.outstandNumbers')}</span>
                  <Badge variant="outline" className="text-[10px] tabular-nums">
                    {selectedMetrics.length}/{catalog.metrics.length}
                  </Badge>
                </CardTitle>
                <div className="relative">
                  <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 size-3.5 text-muted-foreground rtl:left-auto rtl:right-2.5" />
                  <Input
                    value={metricSearch}
                    onChange={(e) => setMetricSearch(e.target.value)}
                    placeholder={t('customReports.searchMetrics')}
                    className="h-8 text-xs pl-8 rtl:pl-3 rtl:pr-8"
                  />
                </div>
              </CardHeader>
              <CardContent className="p-3 space-y-2.5 max-h-[520px] overflow-y-auto">
                {filteredMetricsByCategory.map((cat) => {
                  const isOpen = Boolean(metricSearch.trim()) || openCategories[cat.id] !== false;
                  const checkedInCat = cat.items.filter((i) => selectedMetrics.includes(i.id)).length;
                  return (
                    <div key={cat.id} className="rounded-xl border border-border overflow-hidden">
                      <div
                        onClick={() =>
                          setOpenCategories((prev) => ({ ...prev, [cat.id]: !isOpen }))
                        }
                        className="flex items-center justify-between px-3 py-2 bg-muted/40 cursor-pointer select-none"
                      >
                        <span className="text-xs font-bold text-foreground flex items-center gap-2">
                          <span>{isUiAr ? cat.labelAr : cat.labelEn}</span>
                          <span className="text-[10px] text-muted-foreground font-semibold tabular-nums">
                            ({checkedInCat}/{cat.items.length})
                          </span>
                        </span>
                        <div className="flex items-center gap-1.5" onClick={(e) => e.stopPropagation()}>
                          <button
                            type="button"
                            onClick={() => toggleCategoryMetrics(cat.id, true)}
                            className="text-[10px] font-semibold text-[#1D61E7] hover:underline px-1 cursor-pointer"
                          >
                            {t('common.all')}
                          </button>
                          <button
                            type="button"
                            onClick={() => toggleCategoryMetrics(cat.id, false)}
                            className="text-[10px] font-semibold text-muted-foreground hover:underline px-1 cursor-pointer"
                          >
                            {isUiAr ? 'إلغاء' : 'None'}
                          </button>
                          {isOpen ? (
                            <ChevronUp className="size-3.5 text-muted-foreground" />
                          ) : (
                            <ChevronDown className="size-3.5 text-muted-foreground" />
                          )}
                        </div>
                      </div>

                      {isOpen && (
                        <div className="p-2 space-y-1 bg-background">
                          {cat.items.map((m) => {
                            const checked = selectedMetrics.includes(m.id);
                            const liveVal = preview?.allMetricValues?.[m.id];
                            return (
                              <button
                                key={m.id}
                                type="button"
                                onClick={() => toggleMetric(m.id)}
                                className={`w-full flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg text-xs transition-colors cursor-pointer ${
                                  checked ? 'bg-[#1D61E7]/8 text-foreground' : 'hover:bg-muted/40 text-muted-foreground'
                                }`}
                              >
                                <span className="flex items-center gap-2 min-w-0">
                                  {checked ? (
                                    <CheckSquare className="size-3.5 text-[#1D61E7] shrink-0" />
                                  ) : (
                                    <Square className="size-3.5 text-muted-foreground/70 shrink-0" />
                                  )}
                                  <span className="truncate font-medium">
                                    {isUiAr ? m.labelAr : m.labelEn}
                                  </span>
                                  {m.platformHint && (
                                    <span className="text-[9px] px-1 py-0.5 rounded bg-muted text-muted-foreground shrink-0">
                                      {m.platformHint}
                                    </span>
                                  )}
                                </span>
                                <span className="text-[11px] font-bold tabular-nums text-foreground shrink-0">
                                  {preview ? formatLiveBadgeValue(liveVal, m) : '—'}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })}
              </CardContent>
            </Card>
          )}

          {/* Custom Manual KPIs + Notes Inputs */}
          {(selectedSections.includes('manualMetrics') || selectedSections.includes('notes')) && (
            <Card className="border border-border bg-card">
              <CardContent className="p-4 space-y-4">
                {selectedSections.includes('manualMetrics') && (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <Label className="text-xs font-bold">{t('customReports.manualMetricsTitle')}</Label>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        className="h-6 text-[11px] px-2 text-[#1D61E7]"
                        onClick={() => setManualMetrics((prev) => [...prev, { label: '', value: '' }])}
                      >
                        <Plus className="size-3 mr-1" /> {isUiAr ? 'إضافة رقم' : 'Add Metric'}
                      </Button>
                    </div>
                    <div className="space-y-2">
                      {manualMetrics.map((m, idx) => (
                        <div key={idx} className="flex items-center gap-2">
                          <Input
                            value={m.label}
                            onChange={(e) =>
                              setManualMetrics((prev) =>
                                prev.map((it, i) => (i === idx ? { ...it, label: e.target.value } : it))
                              )
                            }
                            placeholder={isUiAr ? 'الاسم (مثال: Ad Spend)' : 'Label (e.g. Ad Spend)'}
                            className="h-8 text-xs flex-1"
                          />
                          <Input
                            value={m.value}
                            onChange={(e) =>
                              setManualMetrics((prev) =>
                                prev.map((it, i) => (i === idx ? { ...it, value: e.target.value } : it))
                              )
                            }
                            placeholder={isUiAr ? 'القيمة' : 'Value'}
                            className="h-8 text-xs w-32"
                          />
                          <Button
                            type="button"
                            size="icon"
                            variant="ghost"
                            className="size-8 text-muted-foreground hover:text-rose-600"
                            onClick={() => setManualMetrics((prev) => prev.filter((_, i) => i !== idx))}
                          >
                            <Trash2 className="size-3.5" />
                          </Button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {selectedSections.includes('notes') && (
                  <div className="space-y-1.5">
                    <Label className="text-xs font-bold">{t('closedClients.report.notes')}</Label>
                    <Textarea
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      rows={3}
                      placeholder={
                        isUiAr
                          ? 'أبرز النتائج والتوصيات للشهر القادم...'
                          : 'Key wins, highlights, and recommendations for next period...'
                      }
                      className="text-xs"
                    />
                  </div>
                )}

                <div className="flex items-center justify-between pt-1">
                  <label className="inline-flex items-center gap-2 text-xs text-muted-foreground cursor-pointer">
                    <input
                      type="checkbox"
                      checked={showLogo}
                      onChange={(e) => setShowLogo(e.target.checked)}
                      className="rounded border-border accent-[#1D61E7]"
                    />
                    <span>{t('customReports.includeLogo')}</span>
                  </label>
                </div>
              </CardContent>
            </Card>
          )}
        </div>

        {/* RIGHT PANE: Live Preview & Saved Reports */}
        <div className="xl:col-span-7 space-y-4">
          <div className="inline-flex items-center gap-1 rounded-xl border border-border bg-muted/50 p-1">
            <button
              type="button"
              onClick={() => setRightView('preview')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-all cursor-pointer ${
                rightView === 'preview'
                  ? 'bg-background text-[#1D61E7] shadow-xs dark:text-primary'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              <Eye className="size-3.5" />
              <span>{t('customReports.livePreview')}</span>
            </button>
            <button
              type="button"
              onClick={() => setRightView('saved')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-all cursor-pointer ${
                rightView === 'saved'
                  ? 'bg-background text-[#1D61E7] shadow-xs dark:text-primary'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              <History className="size-3.5" />
              <span>
                {t('customReports.savedReports')} ({savedReports.length})
              </span>
            </button>
          </div>

          {rightView === 'saved' ? (
            <Card className="border border-border bg-card">
              <CardContent className="p-4 sm:p-5 space-y-3">
                {savedReports.length === 0 ? (
                  <div className="py-14 text-center text-xs text-muted-foreground space-y-2">
                    <FolderOpen className="size-10 mx-auto text-muted-foreground/40" />
                    <p>{t('customReports.noSavedYet')}</p>
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {savedReports.map((rep) => (
                      <div
                        key={rep.id}
                        className="p-3.5 rounded-xl border border-border bg-muted/20 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                      >
                        <div className="min-w-0 space-y-1">
                          <div className="flex items-center gap-2">
                            <span className="font-bold text-sm text-foreground truncate">{rep.title}</span>
                            {rep.is_template ? (
                              <Badge variant="outline" className="text-[10px] bg-amber-500/10 text-amber-700 border-amber-500/20">
                                {isUiAr ? 'قالب' : 'Preset'}
                              </Badge>
                            ) : (
                              <Badge variant="outline" className="text-[10px] uppercase">
                                {rep.language}
                              </Badge>
                            )}
                          </div>
                          <p className="text-[11px] text-muted-foreground">
                            {formatPeriodDate(rep.period_since, locale)} → {formatPeriodDate(rep.period_until, locale)} ·{' '}
                            {(rep.config_json?.selectedMetrics || []).length} {isUiAr ? 'مؤشر' : 'metrics'}
                          </p>
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => loadIntoBuilder(rep)}
                            className="h-7 text-[11px] px-2.5"
                          >
                            {isUiAr ? 'فتح في المحرر' : 'Load'}
                          </Button>
                          {!rep.is_template && (
                            <DropdownMenu>
                              <DropdownMenuTrigger
                                render={
                                  <Button type="button" size="sm" variant="outline" className="h-7 text-[11px] px-2.5 gap-1">
                                    <Download className="size-3" />
                                    {t('customReports.exportShort')}
                                  </Button>
                                }
                              />
                              <DropdownMenuContent align="end">
                                <DropdownMenuItem onClick={() => handleExport('pdf', rep.id)}>PDF (.pdf)</DropdownMenuItem>
                                <DropdownMenuItem onClick={() => handleExport('docx', rep.id)}>Word (.docx)</DropdownMenuItem>
                                <DropdownMenuItem onClick={() => handleExport('xlsx', rep.id)}>Excel (.xlsx)</DropdownMenuItem>
                                <DropdownMenuItem onClick={() => handleExport('csv', rep.id)}>CSV (.csv)</DropdownMenuItem>
                                <DropdownMenuItem onClick={() => handleExport('html', rep.id)}>Print / HTML</DropdownMenuItem>
                              </DropdownMenuContent>
                            </DropdownMenu>
                          )}
                          {canSave && (
                            <Button
                              type="button"
                              size="icon"
                              variant="ghost"
                              className="size-7 text-muted-foreground hover:text-rose-600"
                              onClick={() => handleDeleteSaved(rep.id)}
                            >
                              <Trash2 className="size-3.5" />
                            </Button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          ) : loadingPreview && !preview ? (
            <Card className="border border-border bg-card">
              <CardContent className="py-20 flex flex-col items-center justify-center gap-2">
                <Loader2 className="size-8 animate-spin text-[#1D61E7]" />
                <p className="text-xs text-muted-foreground">{t('common.loading')}</p>
              </CardContent>
            </Card>
          ) : !preview ? (
            <Card className="border border-dashed border-border bg-muted/20">
              <CardContent className="py-20 text-center text-xs text-muted-foreground">
                {t('tasks.selectClient')}
              </CardContent>
            </Card>
          ) : (
            <div
              dir={preview.lang === 'ar' ? 'rtl' : 'ltr'}
              className="rounded-2xl border border-border bg-card shadow-sm overflow-hidden"
            >
              {/* Branded Report Document Header */}
              <div className="bg-gradient-to-r from-[#1D61E7] to-[#1545B3] text-white p-5 sm:p-6 flex items-center justify-between gap-4">
                <div className="space-y-1 min-w-0">
                  <div className="flex items-center gap-2">
                    <h2 className="text-lg sm:text-xl font-extrabold tracking-tight truncate">
                      {preview.title}
                    </h2>
                    {loadingPreview && <Loader2 className="size-4 animate-spin opacity-80 shrink-0" />}
                  </div>
                  <p className="text-xs text-blue-100">
                    {preview.client.name}
                    {preview.client.company ? ` · ${preview.client.company}` : ''} · {preview.periodLabel}
                    {preview.preparedBy ? ` · ${preview.preparedBy}` : ''}
                  </p>
                </div>
                {showLogo && (
                  <SocialAvatar src={preview.client.logo_url} name={preview.client.name} size="lg" />
                )}
              </div>

              <div className="p-5 sm:p-6 space-y-6">
                {/* 1. Selected Outstand KPIs */}
                {preview.sections.selectedMetrics && preview.selectedMetricGroups.length > 0 && (
                  <div className="space-y-4">
                    {preview.selectedMetricGroups.map((grp) => (
                      <div key={grp.category} className="space-y-2">
                        <h4 className="text-[11px] font-bold uppercase tracking-wider text-[#1D61E7]">
                          {grp.categoryLabel}
                        </h4>
                        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2.5">
                          {grp.items.map((it) => (
                            <div
                              key={it.id}
                              className="p-3 rounded-xl border border-border bg-muted/25 space-y-1"
                            >
                              <div className="flex items-center justify-between gap-1">
                                <span className="text-[11px] text-muted-foreground font-medium truncate">
                                  {it.label}
                                </span>
                                {it.platformHint && (
                                  <span className="text-[9px] px-1 rounded bg-background border border-border text-muted-foreground shrink-0">
                                    {it.platformHint}
                                  </span>
                                )}
                              </div>
                              <p className="text-base font-extrabold tabular-nums text-foreground">
                                {it.formattedValue}
                              </p>
                            </div>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {/* 2. Deliverables vs Target */}
                {preview.sections.deliverables && preview.deliverables && (
                  <div className="space-y-2.5">
                    <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground border-b border-border pb-1.5">
                      {preview.lang === 'ar' ? 'التسليمات الشهرية مقابل المستهدف' : 'Monthly Deliverables vs Targets'}
                    </h4>
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>{preview.lang === 'ar' ? 'النوع' : 'Type'}</TableHead>
                          <TableHead className="text-center">{preview.lang === 'ar' ? 'المستهدف' : 'Target'}</TableHead>
                          <TableHead className="text-center">{preview.lang === 'ar' ? 'المنشور' : 'Published'}</TableHead>
                          <TableHead className="text-center">{preview.lang === 'ar' ? 'النسبة' : 'Completion'}</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {preview.deliverables.rows.map((d) => (
                          <TableRow key={d.key}>
                            <TableCell className="font-semibold text-xs">{d.label}</TableCell>
                            <TableCell className="text-center text-xs tabular-nums">{d.target}</TableCell>
                            <TableCell className="text-center text-xs font-bold tabular-nums">{d.published}</TableCell>
                            <TableCell className="text-center text-xs tabular-nums">
                              {d.completionPct !== null ? `${d.completionPct}%` : '—'}
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                )}

                {/* 3. Platform Breakdown */}
                {preview.sections.platformBreakdown && preview.platformBreakdown && preview.platformBreakdown.length > 0 && (
                  <div className="space-y-2.5">
                    <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground border-b border-border pb-1.5">
                      {preview.lang === 'ar' ? 'مقارنة المنصات' : 'Per-Platform Comparison'}
                    </h4>
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>{preview.lang === 'ar' ? 'المنصة' : 'Platform'}</TableHead>
                          <TableHead className="text-right">{preview.lang === 'ar' ? 'المتابعون' : 'Followers'}</TableHead>
                          <TableHead className="text-right">{preview.lang === 'ar' ? 'المشاهدات' : 'Views'}</TableHead>
                          <TableHead className="text-right">{preview.lang === 'ar' ? 'التفاعل' : 'Interactions'}</TableHead>
                          <TableHead className="text-right">ER %</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {preview.platformBreakdown.map((p, i) => (
                          <TableRow key={`${String(p.platform)}-${i}`}>
                            <TableCell>
                              <PlatformBadge platform={String(p.platform)} />
                            </TableCell>
                            <TableCell className="text-right text-xs tabular-nums">
                              {Number(p.followers_count || 0).toLocaleString()}
                            </TableCell>
                            <TableCell className="text-right text-xs font-bold tabular-nums">
                              {Number(p.views || 0).toLocaleString()}
                            </TableCell>
                            <TableCell className="text-right text-xs tabular-nums">
                              {Number(p.total_interactions || 0).toLocaleString()}
                            </TableCell>
                            <TableCell className="text-right text-xs tabular-nums">
                              {String(p.engagement_rate ?? 0)}%
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                )}

                {/* 4. Per-Account Breakdown */}
                {preview.sections.accountBreakdown && preview.accountBreakdown && preview.accountBreakdown.length > 0 && (
                  <div className="space-y-2.5">
                    <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground border-b border-border pb-1.5">
                      {preview.lang === 'ar' ? 'تفصيل الحسابات' : 'Per-Account Breakdown'}
                    </h4>
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>{preview.lang === 'ar' ? 'الحساب' : 'Account'}</TableHead>
                          <TableHead>{preview.lang === 'ar' ? 'المنصة' : 'Platform'}</TableHead>
                          <TableHead className="text-right">{preview.lang === 'ar' ? 'المتابعون' : 'Followers'}</TableHead>
                          <TableHead className="text-right">{preview.lang === 'ar' ? 'المشاهدات' : 'Views'}</TableHead>
                          <TableHead className="text-right">{preview.lang === 'ar' ? 'التفاعل' : 'Interactions'}</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {preview.accountBreakdown.map((a, idx) => (
                          <TableRow key={`${String(a.outstand_account_id || a.account_name)}-${idx}`}>
                            <TableCell className="font-semibold text-xs">{String(a.account_name)}</TableCell>
                            <TableCell>
                              <PlatformBadge platform={String(a.platform)} />
                            </TableCell>
                            <TableCell className="text-right text-xs tabular-nums">
                              {Number(a.followers_count || 0).toLocaleString()}
                            </TableCell>
                            <TableCell className="text-right text-xs font-bold tabular-nums">
                              {Number(a.views || 0).toLocaleString()}
                            </TableCell>
                            <TableCell className="text-right text-xs tabular-nums">
                              {Number(a.total_interactions || 0).toLocaleString()}
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                )}

                {/* 5. Month-to-Month Progress */}
                {preview.sections.monthlyProgress && preview.monthlyProgress && preview.monthlyProgress.combined.length > 0 && (
                  <div className="space-y-2.5">
                    <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground border-b border-border pb-1.5">
                      {preview.lang === 'ar'
                        ? `التطور الشهري (${preview.monthlyProgress.months} أشهر)`
                        : `Month-to-Month Progress (${preview.monthlyProgress.months}M)`}
                    </h4>
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>{preview.lang === 'ar' ? 'الشهر' : 'Month'}</TableHead>
                          <TableHead className="text-right">{preview.lang === 'ar' ? 'المتابعون' : 'Followers'}</TableHead>
                          <TableHead className="text-right">{preview.lang === 'ar' ? 'المشاهدات' : 'Views'}</TableHead>
                          <TableHead className="text-right">{preview.lang === 'ar' ? 'التفاعل' : 'Interactions'}</TableHead>
                          <TableHead className="text-right">ER %</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {preview.monthlyProgress.combined.map((m) => (
                          <TableRow key={String(m.month_key)}>
                            <TableCell className="font-semibold text-xs tabular-nums">{String(m.month_key)}</TableCell>
                            <TableCell className="text-right text-xs tabular-nums">
                              {Number(m.followers_count || 0).toLocaleString()}
                            </TableCell>
                            <TableCell className="text-right text-xs font-bold tabular-nums">
                              {Number(m.views || 0).toLocaleString()}
                            </TableCell>
                            <TableCell className="text-right text-xs tabular-nums">
                              {Number(m.total_interactions || 0).toLocaleString()}
                            </TableCell>
                            <TableCell className="text-right text-xs tabular-nums">
                              {String(m.engagement_rate ?? 0)}%
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                )}

                {/* 6. Format Performance */}
                {preview.sections.formatPerformance && preview.formatPerformance && preview.formatPerformance.length > 0 && (
                  <div className="space-y-2.5">
                    <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground border-b border-border pb-1.5">
                      {preview.lang === 'ar' ? 'أداء أنواع المحتوى' : 'Content Format Performance'}
                    </h4>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                      {preview.formatPerformance.map((f, idx) => (
                        <div key={`${String(f.post_type)}-${idx}`} className="p-3 rounded-xl border border-border bg-muted/20 space-y-1">
                          <span className="text-[11px] font-bold uppercase text-[#1D61E7]">{String(f.post_type)}</span>
                          <p className="text-sm font-bold tabular-nums">{Number(f.avg_views || 0).toLocaleString()} avg views</p>
                          <p className="text-[11px] text-muted-foreground tabular-nums">
                            {String(f.count)} items · {String(f.avg_engagement_rate)}% ER
                          </p>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* 7. Top Posts */}
                {preview.sections.topPosts && preview.topPosts && preview.topPosts.length > 0 && (
                  <div className="space-y-2.5">
                    <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground border-b border-border pb-1.5">
                      {preview.lang === 'ar' ? 'أفضل المنشورات' : 'Top Performing Posts'}
                    </h4>
                    <div className="space-y-2">
                      {preview.topPosts.map((p, idx) => (
                        <div
                          key={`${String(p.id || p.post_id)}-${idx}`}
                          className="p-3 rounded-xl border border-border bg-muted/20 flex items-center justify-between gap-3"
                        >
                          <div className="min-w-0 space-y-1">
                            <div className="flex items-center gap-1.5">
                              <PlatformBadge platform={String(p.platform)} />
                              <Badge variant="outline" className="text-[10px] capitalize">
                                {String(p.post_type || 'post')}
                              </Badge>
                              {typeof p.permalink === 'string' && p.permalink && (
                                <a
                                  href={p.permalink}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="text-[#1D61E7] hover:underline inline-flex items-center"
                                >
                                  <ExternalLink className="size-3" />
                                </a>
                              )}
                            </div>
                            <p className="text-xs font-medium text-foreground line-clamp-1">
                              {String(p.caption || '(No caption)')}
                            </p>
                          </div>
                          <div className="text-end shrink-0 text-xs tabular-nums">
                            <p className="font-bold text-foreground">
                              {Number(p.views_count || p.total_plays || 0).toLocaleString()} views
                            </p>
                            <p className="text-[11px] text-muted-foreground">
                              {Number(p.total_interactions || 0).toLocaleString()} eng · {String(p.computed_engagement_rate || 0)}%
                            </p>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* 8. Audience Demographics */}
                {preview.sections.demographics && preview.demographics && preview.demographics.length > 0 && (
                  <div className="space-y-2.5">
                    <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground border-b border-border pb-1.5">
                      {preview.lang === 'ar' ? 'التركيبة الديموغرافية للجمهور' : 'Audience Demographics'}
                    </h4>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      {preview.demographics.map((acc) => (
                        <div key={acc.accountId} className="p-3 rounded-xl border border-border bg-muted/20 space-y-2">
                          <div className="flex items-center justify-between">
                            <span className="font-bold text-xs">{acc.accountName}</span>
                            <PlatformBadge platform={acc.platform} />
                          </div>
                          {acc.breakdowns.map((b) => (
                            <div key={`${acc.accountId}-${b.breakdown}`} className="space-y-1 pt-1 border-t border-border/50">
                              <span className="text-[10px] font-bold uppercase text-muted-foreground">{b.breakdown}</span>
                              {b.items.map((it, idx) => (
                                <div key={`${acc.accountId}-${b.breakdown}-${idx}`} className="flex justify-between text-[11px]">
                                  <span className="truncate">{it.label}</span>
                                  <span className="font-semibold tabular-nums shrink-0">
                                    {it.value.toLocaleString()}
                                    {it.percentage != null ? ` (${it.percentage}%)` : ''}
                                  </span>
                                </div>
                              ))}
                            </div>
                          ))}
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* 9. Inbox Summary */}
                {preview.sections.inboxSummary && preview.inboxSummary && (
                  <div className="space-y-2.5">
                    <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground border-b border-border pb-1.5">
                      {preview.lang === 'ar' ? 'ملخص الرسائل والتعليقات' : 'Unified Inbox Summary'}
                    </h4>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
                      <div className="p-3 rounded-xl border border-border bg-muted/20">
                        <p className="text-[11px] text-muted-foreground">{preview.lang === 'ar' ? 'المحادثات' : 'Conversations'}</p>
                        <p className="text-base font-bold tabular-nums">{preview.inboxSummary.dm_conversations_total}</p>
                      </div>
                      <div className="p-3 rounded-xl border border-border bg-muted/20">
                        <p className="text-[11px] text-muted-foreground">{preview.lang === 'ar' ? 'الرسائل الواردة' : 'Inbound DMs'}</p>
                        <p className="text-base font-bold tabular-nums">{preview.inboxSummary.inbound_messages_count}</p>
                      </div>
                      <div className="p-3 rounded-xl border border-border bg-muted/20">
                        <p className="text-[11px] text-muted-foreground">{preview.lang === 'ar' ? 'ردود الفريق' : 'Team Replies'}</p>
                        <p className="text-base font-bold tabular-nums">{preview.inboxSummary.outbound_replies_count}</p>
                      </div>
                      <div className="p-3 rounded-xl border border-border bg-muted/20">
                        <p className="text-[11px] text-muted-foreground">{preview.lang === 'ar' ? 'التعليقات' : 'Comments'}</p>
                        <p className="text-base font-bold tabular-nums">{preview.inboxSummary.comments_total}</p>
                      </div>
                    </div>
                  </div>
                )}

                {/* 10. Custom Manual Metrics */}
                {preview.sections.manualMetrics && preview.manualMetrics && preview.manualMetrics.length > 0 && (
                  <div className="space-y-2.5">
                    <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground border-b border-border pb-1.5">
                      {preview.lang === 'ar' ? 'مؤشرات إضافية مخصصة' : 'Custom Metrics'}
                    </h4>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                      {preview.manualMetrics.map((m, idx) => (
                        <div key={`${m.label}-${idx}`} className="p-3 rounded-xl border border-border bg-muted/20">
                          <p className="text-[11px] text-muted-foreground">{m.label}</p>
                          <p className="text-base font-bold">{m.value}</p>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* 11. Notes */}
                {preview.sections.notes && preview.notes && (
                  <div className="space-y-2">
                    <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground border-b border-border pb-1.5">
                      {preview.lang === 'ar' ? 'الملخص التنفيذي والملاحظات' : 'Executive Summary & Notes'}
                    </h4>
                    <p className="text-xs text-foreground whitespace-pre-wrap leading-relaxed bg-muted/30 p-3.5 rounded-xl border border-border">
                      {preview.notes}
                    </p>
                  </div>
                )}

                {/* Empty selection guard */}
                {selectedMetrics.length === 0 && selectedSections.length === 0 && (
                  <div className="py-12 text-center text-xs text-muted-foreground">
                    {t('customReports.emptySelection')}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>

    </div>
  );
}
