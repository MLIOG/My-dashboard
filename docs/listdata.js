import { all } from './core.js';
// Games have a page of their own.
export const GAMES = { key: 'games', name: 'Games', status: ['Want to play', 'Playing', 'Finished'] };
export const PLATFORMS = ['Steam', 'PlayStation', 'Xbox', 'Nintendo', 'PC', 'Phone', 'Other'];
export const platformOf = s => (/steam/i.test(s) ? 'Steam' : /play ?station|\bps ?[1-5]\b|psn/i.test(s) ? 'PlayStation' : /xbox/i.test(s) ? 'Xbox' : /nintendo|switch|wii/i.test(s) ? 'Nintendo' : /\bpc\b|epic|gog/i.test(s) ? 'PC' : '');
export const plainTitle = s => s.replace(/[™®©]/g, '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f™®©]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
export const BUILTIN = [
  { key: 'movies', name: 'Movies', status: ['Want to watch', 'Watching', 'Watched'] },
  { key: 'series', name: 'TV series', status: ['Want to watch', 'Watching', 'Finished'] }
];
export const allLists = () => [...BUILTIN, ...all('list').sort((a, b) => a.created - b.created).map(l => ({ key: l.id, name: l.name, status: ['Planned', 'Now', 'Done'], id: l.id }))];
export const withGames = () => [GAMES, ...allLists()];
export const statusName = (l, s) => l.status[s] || l.status[0];
