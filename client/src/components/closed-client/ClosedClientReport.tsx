'use client';

import { Client, ClientReport } from '@/types';
import CustomReportBuilder from '@/components/reports/CustomReportBuilder';

interface ClosedClientReportProps {
  clientId: string;
  client?: Client;
  reports?: ClientReport[];
  onRefresh: () => void;
}

export default function ClosedClientReport({
  clientId,
  client,
  onRefresh,
}: ClosedClientReportProps) {
  return (
    <CustomReportBuilder
      fixedClientId={clientId}
      fixedClientName={client?.name}
      onReportSaved={onRefresh}
    />
  );
}
