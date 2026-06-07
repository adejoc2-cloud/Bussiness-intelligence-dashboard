import { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';

import { getStaffSession } from '../lib/staffSession';

export function StaffRouteGuard({ children }: { children: React.ReactNode }) {
  const navigate = useNavigate();
  const session = getStaffSession();

  useEffect(() => {
    if (!session) {
      navigate('/staff', { replace: true });
    }
  }, [navigate, session]);

  if (!session) {
    return null;
  }

  return <>{children}</>;
}
