// Four urgency colours, used for tasks and animals. The keys are the old priority names, so saved tasks keep their level.
export const URGENCY = { must: 'Urgent', should: 'High', could: 'Medium', wont: 'Low' };
export const RANK = { must: 4, should: 3, could: 2, wont: 1 };
export const top = list => list.reduce((best, t) => (RANK[t.prio] > (RANK[best] || 0) ? t.prio : best), '');
