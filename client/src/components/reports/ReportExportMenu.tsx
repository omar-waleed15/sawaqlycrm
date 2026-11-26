'use client';

import { useState } from 'react';
import { reportsApi } from '@/lib/api';
import { useLanguage } from '@/lib/i18n';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  Download,
  FileSpreadsheet,
  FileText,
  FileDown,
  Loader2,
} from 'lucide-react';

export type MonthlyReportExportFormat = 'xlsx' | 'docx' | 'pdf';

interface ReportExportMenuProps {
  clientId: string;
  clientName?: string;
  month: string; // YYYY-MM or YYYY-MM-DD
  compact?: boolean;
}

export default function ReportExportMenu({
  clientId,
  clientName,
  month,
  compact = false,
}: ReportExportMenuProps) {
  const { t, locale } = useLanguage();
  const [exportingFormat, setExportingFormat] = useState<MonthlyReportExportFormat | null>(null);

  const normalizedMonth = month.substring(0, 7);
  const lang: 'en' | 'ar' = locale === 'ar' ? 'ar' : 'en';

  const handleExport = async (format: MonthlyReportExportFormat) => {
    if (exportingFormat) return;
    setExportingFormat(format);

    try {
      const safeName = (clientName || 'client').replace(/[^a-zA-Z0-9_-]+/g, '_');
      await reportsApi.exportClientMonthlyReport(
        clientId,
        normalizedMonth,
        format,
        lang,
        `${safeName}_${normalizedMonth}.${format}`
      );
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code;
      if (format === 'pdf' && code === 'PDF_CHROME_UNAVAILABLE') {
        // Fallback: fetch styled HTML template and trigger browser Print-to-PDF
        try {
          const html = await reportsApi.fetchClientMonthlyReportHtml(
            clientId,
            normalizedMonth,
            lang
          );
          const printWin = window.open('', '_blank', 'width=960,height=800');
          if (printWin) {
            printWin.document.open();
            printWin.document.write(html);
            printWin.document.close();
            printWin.focus();
            setTimeout(() => printWin.print(), 250);
          } else {
            alert(t('reports.exportPopupBlocked'));
          }
          return;
        } catch (fallbackErr: unknown) {
          alert(
            fallbackErr instanceof Error
              ? fallbackErr.message
              : t('reports.exportFailed')
          );
          return;
        }
      }

      alert(err instanceof Error ? err.message : t('reports.exportFailed'));
    } finally {
      setExportingFormat(null);
    }
  };

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          compact ? (
            <Button
              type="button"
              size="icon"
              variant="ghost"
              disabled={Boolean(exportingFormat)}
              className="size-8 text-muted-foreground hover:text-foreground rounded-lg"
              title={t('reports.exportReport')}
            >
              {exportingFormat ? (
                <Loader2 className="size-3.5 animate-spin text-[#1D61E7]" />
              ) : (
                <Download className="size-3.5" />
              )}
            </Button>
          ) : (
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={Boolean(exportingFormat)}
              className="h-8 text-xs font-semibold gap-1.5 rounded-lg"
            >
              {exportingFormat ? (
                <>
                  <Loader2 className="size-3.5 animate-spin text-[#1D61E7]" />
                  {t('reports.exporting')}
                </>
              ) : (
                <>
                  <Download className="size-3.5 text-[#1D61E7]" />
                  {t('reports.exportReport')}
                </>
              )}
            </Button>
          )
        }
      />
      <DropdownMenuContent align="end" className="min-w-[170px]">
        <DropdownMenuItem onClick={() => handleExport('xlsx')}>
          <FileSpreadsheet className="size-4 mr-2 rtl:ml-2 rtl:mr-0 text-emerald-600" />
          <span>{t('reports.exportExcel')}</span>
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => handleExport('docx')}>
          <FileText className="size-4 mr-2 rtl:ml-2 rtl:mr-0 text-blue-600" />
          <span>{t('reports.exportWord')}</span>
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => handleExport('pdf')}>
          <FileDown className="size-4 mr-2 rtl:ml-2 rtl:mr-0 text-rose-600" />
          <span>{t('reports.exportPdf')}</span>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
