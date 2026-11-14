/** Personal data requests (NDPA) [Phase 4]: shared types and labels. */
export type DataRequestType =
  'access' | 'correction' | 'deletion' | 'objection' | 'other';

export interface DataRequest {
  _id: string;
  type: DataRequestType;
  details?: string;
  status: 'open' | 'done' | 'refused';
  dueAt: string;
  response?: string;
  createdAt: string;
  staff?: { _id: string; name: string; email: string };
}

export const REQUEST_LABEL: Record<DataRequestType, string> = {
  access: 'A copy of everything HR holds about me',
  correction: 'Correct something',
  deletion: 'Delete something',
  objection: 'Stop using my data for something',
  other: 'Something else',
};

/** Save data as a JSON file download. */
export const saveJson = (data: unknown, name: string) => {
  const url = URL.createObjectURL(
    new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }),
  );
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
};
