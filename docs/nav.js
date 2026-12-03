// Where you are: the chosen day, note, conversation, folder, tag and list.
import { emit } from './core.js';
import { today } from './util.js';

export const nav = { date: today(), note: null, folder: null, convo: null, about: null, tag: null, list: 'movies', animal: null, month: today().slice(0, 7) };
export const here = () => location.hash.slice(1) || 'home';
export function go(view) { if (here() === view) emit('reload'); else location.hash = view; }
export function openDay(date) { nav.date = date; go('home'); }
export function pickDay(date) { nav.date = date; if (here() === 'home') emit('reload'); else emit('day'); }
export function openNote(id) { nav.note = id; nav.folder = null; if (here() === 'notes') emit('opennote'); else go('notes'); }
export function openFolder(f) { nav.folder = f; nav.note = null; go('notes'); }
export function openConvo(id) { nav.convo = id; if (here() === 'ask') emit('openconvo'); else go('ask'); }
export function openTag(t) { nav.tag = t; go('tag'); }
export const openTimeline = () => emit('timeline');
export function openList(k) { if (k === 'games') return go('games'); nav.list = k; go('lists'); }
