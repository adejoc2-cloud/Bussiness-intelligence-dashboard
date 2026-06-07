import type { StaffSession } from '../pages/staff/StaffLogin';

export function getStaffSession(): StaffSession | null {
  try {
    const raw = localStorage.getItem('staffSession');
    if (!raw) return null;
    return JSON.parse(raw) as StaffSession;
  } catch {
    return null;
  }
}

export function isStaffLoggedIn() {
  return getStaffSession() !== null;
}
