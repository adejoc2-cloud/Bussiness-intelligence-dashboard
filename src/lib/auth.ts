import { isStaffLoggedIn } from './staffSession';

export function getBusinessId(): string | null {
  return localStorage.getItem('business_id');
}

export function setBusinessId(id: string | number) {
  localStorage.setItem('business_id', String(id));
}

export function clearStaffSession() {
  localStorage.removeItem('staffSession');
}

export function canAccessOwnerRoutes(): boolean {
  return Boolean(getBusinessId()) && !isStaffLoggedIn();
}

export function canAccessStaffSales(): boolean {
  return isStaffLoggedIn();
}
