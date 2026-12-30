import { cancelRequests, endMembership, groupOf, openRequests } from '@/domain/group-rules';
import { planInputSchema, type Plan, type PlanInput, type TripView } from '@/domain/models';

import { ServiceError, type PlanService } from '../types';
import { readAsViewer, writeAsViewer } from './auth';
import { newId, nowIso, stamps, type Database } from './db';
import { concertView, groupView, isHidden } from './views';

const activePlan = (db: Database, userId: string, concertId: string): Plan | null =>
  db.plans.find((p) => p.userId === userId && p.concertId === concertId && p.status === 'active') ?? null;

async function save(concertId: string, input: PlanInput): Promise<Plan> {
  return writeAsViewer((db, userId) => {
    const parsed = planInputSchema.safeParse(input);
    if (!parsed.success) throw new ServiceError('invalid');
    if (!concertView(db, concertId).joinable.ok) throw new ServiceError('concert_closed');

    const fields: PlanInput = { ...parsed.data, ticketSection: parsed.data.ticketSection || null };
    // One plan per person and concert: a withdrawn one is taken up again instead of adding a second.
    const existing = activePlan(db, userId, concertId)
      ?? db.plans.findLast((p) => p.userId === userId && p.concertId === concertId);
    if (existing) return Object.assign(existing, fields, { status: 'active' as const, updatedAt: nowIso() });
    const plan: Plan = { ...fields, id: newId(), userId, concertId, status: 'active', ...stamps() };
    db.plans.push(plan);
    return plan;
  });
}

async function withdraw(concertId: string): Promise<void> {
  await writeAsViewer((db, userId) => {
    const plan = activePlan(db, userId, concertId);
    if (!plan) throw new ServiceError('plan_required');
    const at = nowIso();
    const group = groupOf(db, userId, concertId);
    if (group) endMembership(db, group.id, userId, 'left', at);
    cancelRequests(db, userId, concertId, at);
    plan.status = 'withdrawn';
    plan.updatedAt = at;
  });
}

function trip(db: Database, userId: string, plan: Plan): TripView {
  const group = groupOf(db, userId, plan.concertId);
  return {
    // Cancelled and past concerts stay in the list, so people learn what happened to their plan.
    concert: concertView(db, plan.concertId),
    plan,
    group: group && groupView(db, group.id, userId),
    openRequests: openRequests(db, userId, plan.concertId).filter((m) => !isHidden(db, m.groupId, userId)).map((m) => groupView(db, m.groupId, userId)),
  };
}

export const plans: PlanService = {
  getMine: (concertId) => readAsViewer((db, userId) => activePlan(db, userId, concertId)),
  save,
  withdraw,
  listTrips: () => readAsViewer((db, userId) => db.plans
    .filter((p) => p.userId === userId && p.status === 'active')
    .map((p) => trip(db, userId, p))
    .sort((a, b) => Date.parse(a.concert.startsAt) - Date.parse(b.concert.startsAt))),
};
