export type PlanType = 'starter' | 'business' | 'enterprise';

export interface Plan {
  id: PlanType;
  name: string;
  monthlyPrice: number;
  staffMin: number;
  staffMax: number;
}

export const PLANS: Record<PlanType, Plan> = {
  starter: {
    id: 'starter',
    name: 'Starter',
    monthlyPrice: 20,
    staffMin: 1,
    staffMax: 5,
  },
  business: {
    id: 'business',
    name: 'Business',
    monthlyPrice: 45,
    staffMin: 6,
    staffMax: 20,
  },
  enterprise: {
    id: 'enterprise',
    name: 'Enterprise',
    monthlyPrice: 85,
    staffMin: 21,
    staffMax: Infinity,
  },
};

const SETUP_FEE = 20;

export function getPlanForStaffCount(staffCount: number): Plan {
  if (staffCount <= 5) return PLANS.starter;
  if (staffCount <= 20) return PLANS.business;
  return PLANS.enterprise;
}

export function getDaysRemaining(trialEndDate: string | null): number {
  if (!trialEndDate) return 0;
  const end = new Date(trialEndDate);
  const now = new Date();
  const diffTime = end.getTime() - now.getTime();
  const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
  return Math.max(0, diffDays);
}

export function getTrialEndDate(): string {
  const now = new Date();
  const trialEnd = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);
  return trialEnd.toISOString();
}

export function isTrialActive(trialEndDate: string | null): boolean {
  if (!trialEndDate) return false;
  return getDaysRemaining(trialEndDate) > 0;
}

export function calculateTotalPrice(plan: Plan, months: number = 1): number {
  const subscriptionTotal = plan.monthlyPrice * months;
  return subscriptionTotal + SETUP_FEE;
}
