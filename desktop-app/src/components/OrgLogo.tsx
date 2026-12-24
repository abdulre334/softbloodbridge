import { useQuery } from '@tanstack/react-query';
import { getImage } from '../lib/api.ts';

export function OrgLogo({ id, alt = '', className }: { id: string; alt?: string; className: string }) {
  const q = useQuery({ queryKey: ['image', id], queryFn: () => getImage(`/public/files/${id}`), staleTime: Infinity });
  return q.data ? <img src={q.data} alt={alt} className={className} /> : <span className={className} />;
}
