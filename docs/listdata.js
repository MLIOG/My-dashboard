import { all } from './core.js';
export const BUILTIN = [
  { key: 'games', name: 'Games', status: ['Want to play', 'Playing', 'Finished'] },
  { key: 'movies', name: 'Movies', status: ['Want to watch', 'Watching', 'Watched'] },
  { key: 'series', name: 'TV series', status: ['Want to watch', 'Watching', 'Finished'] }
];
export const allLists = () => [...BUILTIN, ...all('list').sort((a, b) => a.created - b.created).map(l => ({ key: l.id, name: l.name, status: ['Planned', 'Now', 'Done'], id: l.id }))];
export const statusName = (l, s) => l.status[s] || l.status[0];
