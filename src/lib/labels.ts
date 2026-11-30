import type { Status, Tier } from './pipeline';

export const STATUS_META: Record<Status, { label: string; tone: string; short: string; blurb: string; action: string }> = {
  RISING: {
    label: 'Booming',
    tone: 'up',
    short: 'Rising',
    blurb: 'Forecast above the recent buying norm.',
    action: 'Prepare stock and review the opportunity.',
  },
  SLOWING: {
    label: 'Going low',
    tone: 'warn',
    short: 'Slowing',
    blurb: 'Forecast below the recent buying norm.',
    action: 'Check service, pricing or demand issues.',
  },
  STABLE: {
    label: 'Steady',
    tone: 'neutral',
    short: 'Stable',
    blurb: 'Forecast in line with recent purchases.',
    action: 'Continue routine monitoring.',
  },
  'GONE QUIET': {
    label: 'Stopped',
    tone: 'down',
    short: 'Gone quiet',
    blurb: 'No purchase recorded for two or more months.',
    action: 'Contact the customer to understand inactivity.',
  },
};

export const TIER_META: Record<Tier, { label: string; tone: string; blurb: string }> = {
  KEY: { label: 'KEY', tone: 'gold', blurb: 'Contributes to the first 80% of forecast revenue.' },
  GROWTH: { label: 'GROWTH', tone: 'sky', blurb: 'Next 15% of forecast revenue contribution.' },
  LOW: { label: 'LOW', tone: 'muted', blurb: 'Remaining forecast revenue contribution.' },
};

export const FEATURE_DESCRIPTIONS: { name: string; label: string }[] = [
  { name: 'rev_lag1 … rev_lag3', label: 'Revenue in each of the last three months.' },
  { name: 'rev_roll3 / rev_roll6', label: '3- and 6-month trailing average revenue.' },
  { name: 'rev_momentum', label: 'Rolling-3 average minus rolling-6 average (short-term vs long-term).' },
  { name: 'rev_mean / rev_max', label: 'Average and best month revenue since the first purchase.' },
  { name: 'qty_*', label: 'The same lag, rolling, momentum and level features for quantity.' },
  { name: 'recency', label: 'Months since the last purchase with revenue.' },
  { name: 'tenure', label: 'Months since the customer first appeared.' },
  { name: 'zero_streak', label: 'Consecutive months with no purchase, ending at the forecast origin.' },
  { name: 'month_of_year / sin / cos', label: 'Calendar position, so seasonality can be learned.' },
];
