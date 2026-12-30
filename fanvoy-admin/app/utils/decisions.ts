import type { Decision, LoggedAction } from '#shared/types/admin-api';

const DELETED = 'deleted-user-';
export const isDeletedAccount = (id: string) => id.startsWith(DELETED);
/** "a1b2c3d4e5f6" for "deleted-user-a1b2c3d4e5f6" */
export const codeOf = (label: string) => label.replace(DELETED, '');

/** What a decision was about: its name, and the page that shows it, when there still is one. */
export function targetOf({ action, target: { type, id }, name, hasReports }: Decision, isOwner: boolean): { name: string; to?: string; code?: string } {
  const report = hasReports ? `/reports/${type}/${id}` : undefined;
  switch (type) {
    case 'admin': return { name: name ?? texts.log.formerAdmin, to: name && isOwner ? '/team' : undefined };
    case 'invitation': return { name: name ?? texts.log.hiddenInvitation };
    case 'user': {
      if (isDeletedAccount(id)) return { name: texts.reports.deletedPerson, to: report, code: codeOf(id) };
      const isAboutReports = action === 'review' || action === 'close';
      return { name: name ?? texts.reports.gone.user, to: isAboutReports && report ? report : name ? `/people/${id}` : report };
    }
    case 'concert':
    case 'group': {
      const isAboutReports = action === 'review' || action === 'close';
      return { name: nameOfReport({ type, id, name }), to: isAboutReports && report ? report : name ? `/${type}s/${id}` : report };
    }
    default: return { name: nameOfReport({ type, id, name }), to: report };
  }
}

/** The actions in the groups of the filter. */
export const actionKinds: Record<keyof typeof texts.log.kinds, LoggedAction[]> = {
  person: ['suspend', 'lift', 'suspend_deleted', 'lift_deleted'],
  report: ['review', 'close', 'delete_message'],
  concert: ['concert_confirm', 'concert_clear', 'concert_remove', 'concert_postpone', 'concert_cancel'],
  team: ['invite_admin', 'revoke_invitation', 'accept_invitation', 'deactivate_admin', 'activate_admin'],
};

/** Decisions under the day they were made on, in the zone of this browser. */
export function byDay(decisions: readonly Decision[], now: number): { key: string; title: string; decisions: Decision[] }[] {
  const dayOf = (at: number) => new Date(at).toDateString(), days: { key: string; title: string; decisions: Decision[] }[] = [];
  const yesterday = new Date(now);
  yesterday.setDate(yesterday.getDate() - 1);
  for (const decision of decisions) {
    const key = dayOf(Date.parse(decision.at));
    if (days.at(-1)?.key !== key) days.push({ key, title: key === dayOf(now) ? texts.log.today : key === yesterday.toDateString() ? texts.log.yesterday : dayText(decision.at), decisions: [] });
    days.at(-1)!.decisions.push(decision);
  }
  return days;
}
