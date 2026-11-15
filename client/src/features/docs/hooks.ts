import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';

/** In-app documentation [Phase 4]. The server sends only what this person can use. */
export interface DocSection {
  id: string;
  group: string;
  title: string;
  summary: string;
  link?: { to: string; label: string };
  body: string;
}

export interface DocsResponse {
  groups: string[];
  sections: DocSection[];
  /** Super admins and HR read every section */
  fullAccess: boolean;
}

export const useDocs = () =>
  useQuery({
    queryKey: ['docs'],
    queryFn: async () => {
      const { success: _s, ...docs } = await api.get<DocsResponse & { success: boolean }>(
        '/docs',
      );
      return docs;
    },
    staleTime: 10 * 60_000,
  });
