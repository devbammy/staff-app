import { useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Download } from 'lucide-react';
import { toast } from 'sonner';
import { api } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Badge, StatusBadge } from '@/components/ui/badge';
import { formatMinutes } from '@/features/time/hooks';
import { Field, Input, Select } from '@/components/ui/field';
import { EmptyState, ErrorNote, Skeleton, Surface } from '@/components/ui/misc';
import {
  DataTable,
  FilterBar,
  MonthPicker,
  PageHeader,
  Pagination,
  Tab,
  Tabs,
  TabsContent,
  TabsList,
} from '@/components/ui/page';
import { formatTime, formatWorkDay, lagosNow } from '@/lib/format';
import type { AttendanceRecord, PageMeta } from '@/lib/types';
import { downloadBlob, useStaffOptions } from './hooks';

const personName = (r: AttendanceRecord) =>
  typeof r.staff === 'object' && r.staff ? r.staff.name : 'Removed';

export const AttendanceAdminPage = () => {
  const now = lagosNow();
  const [view, setView] = useState<'day' | 'month'>('day');
  const [date, setDate] = useState(now.dateKey);
  const [month, setMonth] = useState(now.monthKey);
  const [staffId, setStaffId] = useState('');
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const [exporting, setExporting] = useState(false);
  const people = useStaffOptions();

  const filters = {
    ...(view === 'day'
      ? { date }
      : { year: month.split('-')[0], month: Number(month.split('-')[1]) }),
    staffId: staffId || undefined,
    status: status || undefined,
  };

  const list = useQuery({
    queryKey: ['admin', 'attendance', filters, page],
    queryFn: () =>
      api.get<{ attendances: AttendanceRecord[]; meta: PageMeta }>(
        '/attendance/attendances',
        {
          ...filters,
          page,
          limit: 50,
        },
      ),
    placeholderData: keepPreviousData,
  });

  const exportXlsx = async () => {
    setExporting(true);
    try {
      const blob = await api.blob('/attendance/export', filters);
      downloadBlob(blob, `attendance-${view === 'day' ? date : month}.xlsx`);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setExporting(false);
    }
  };

  const reset =
    <T,>(set: (v: T) => void) =>
    (v: T) => {
      set(v);
      setPage(1);
    };

  return (
    <>
      <PageHeader
        title="Attendance"
        description="Clock-ins for everyone. Absences and penalties are recorded automatically."
        actions={
          <Button
            onClick={exportXlsx}
            loading={exporting}
            disabled={!list.data?.meta.total}
          >
            <Download />
            Export to Excel
          </Button>
        }
      />
      <Tabs value={view} onValueChange={(v) => reset(setView)(v as 'day' | 'month')}>
        <TabsList>
          <Tab value="day">One day</Tab>
          <Tab value="month">Whole month</Tab>
        </TabsList>
        {/* The panel for the chosen tab (keeps aria-controls valid) */}
        <TabsContent value={view}>
          <FilterBar>
            {view === 'day' ? (
              <Field label="Date">
                {(p) => (
                  <Input
                    {...p}
                    type="date"
                    max={now.dateKey}
                    value={date}
                    onChange={(e) => reset(setDate)(e.target.value)}
                    className="w-44"
                  />
                )}
              </Field>
            ) : (
              <div className="flex flex-col gap-1.5">
                <span className="text-sm font-[560]">Month</span>
                <MonthPicker
                  value={month}
                  onChange={reset(setMonth)}
                  max={now.monthKey}
                />
              </div>
            )}
            <Field label="Person">
              {(p) => (
                <Select
                  {...p}
                  value={staffId}
                  onChange={(e) => reset(setStaffId)(e.target.value)}
                  className="w-56"
                >
                  <option value="">Everyone</option>
                  {people.data?.map((s) => (
                    <option key={s._id} value={s._id}>
                      {s.name}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            <Field label="Status">
              {(p) => (
                <Select
                  {...p}
                  value={status}
                  onChange={(e) => reset(setStatus)(e.target.value)}
                  className="w-40"
                >
                  <option value="">All</option>
                  <option value="present">On time</option>
                  <option value="late">Late</option>
                  <option value="absent">Absent</option>
                  <option value="leave">On leave</option>
                  <option value="weekend">Weekend</option>
                </Select>
              )}
            </Field>
          </FilterBar>
          <Surface>
            {list.isPending ? (
              <div className="flex flex-col gap-3 p-5">
                {[0, 1, 2].map((i) => (
                  <Skeleton key={i} className="h-8 w-full" />
                ))}
              </div>
            ) : list.isError ? (
              <ErrorNote error={list.error} onRetry={() => list.refetch()} />
            ) : (
              <>
                <DataTable
                  caption="Attendance records"
                  rows={list.data.attendances}
                  rowKey={(r) => r._id}
                  empty={<EmptyState title="No records for these filters" />}
                  columns={[
                    {
                      key: 'who',
                      header: 'Person',
                      cell: (r) => <span className="font-[560]">{personName(r)}</span>,
                    },
                    {
                      key: 'day',
                      header: 'Day',
                      cell: (r) => formatWorkDay(r.date),
                      secondary: view === 'day',
                    },
                    {
                      key: 'status',
                      header: 'Status',
                      cell: (r) => (
                        <span className="flex flex-wrap items-center gap-1.5">
                          <StatusBadge status={r.status} />
                          {r.mode === 'remote' ? <Badge>Remote</Badge> : null}
                          {r.mode === 'kiosk' ? <Badge>Reception</Badge> : null}
                          {r.autoClockedOut ? (
                            <Badge tone="late">No clock-out</Badge>
                          ) : null}
                          {r.overtimeMinutes ? (
                            <Badge tone="adire">
                              +{formatMinutes(r.overtimeMinutes)}
                            </Badge>
                          ) : null}
                          {r.corrected ? <Badge>Corrected</Badge> : null}
                        </span>
                      ),
                    },
                    {
                      key: 'in',
                      header: 'In',
                      cell: (r) => (r.clockInTime ? formatTime(r.clockInTime) : '—'),
                      numeric: true,
                    },
                    {
                      key: 'out',
                      header: 'Out',
                      cell: (r) => (r.clockOutTime ? formatTime(r.clockOutTime) : '—'),
                      numeric: true,
                      secondary: true,
                    },
                    {
                      key: 'hours',
                      header: 'Hours',
                      cell: (r) => (r.workedHours ? r.workedHours.toFixed(1) : '—'),
                      numeric: true,
                      secondary: true,
                    },
                  ]}
                />
                <Pagination meta={list.data.meta} onPage={setPage} />
              </>
            )}
          </Surface>
        </TabsContent>
      </Tabs>
    </>
  );
};
