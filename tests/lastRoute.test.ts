import { describe, expect, it } from 'vitest';
import { LAST_ROUTE_MAX_AGE_MS, pickRestoreHash } from '../src/app/lastRoute';

const NOW = 1_800_000_000_000;

describe('pickRestoreHash', () => {
  it('restores a recent route on an empty hash', () => {
    const saved = { hash: '#decks', at: NOW - 60_000 };
    expect(pickRestoreHash('', saved, NOW)).toBe('#decks');
    expect(pickRestoreHash('#', saved, NOW)).toBe('#decks');
  });

  it('keeps sub paths and queries', () => {
    const saved = { hash: '#pdf/doc1?page=7', at: NOW };
    expect(pickRestoreHash('', saved, NOW)).toBe('#pdf/doc1?page=7');
  });

  it('never replaces a hash the page already has', () => {
    const saved = { hash: '#decks', at: NOW };
    expect(pickRestoreHash('#study', saved, NOW)).toBeNull();
  });

  it('ignores an old save so the start page applies again', () => {
    const saved = { hash: '#decks', at: NOW - LAST_ROUTE_MAX_AGE_MS - 1 };
    expect(pickRestoreHash('', saved, NOW)).toBeNull();
  });

  it('ignores a save from the future (clock moved back)', () => {
    expect(pickRestoreHash('', { hash: '#decks', at: NOW + 1000 }, NOW)).toBeNull();
  });

  it('ignores an empty, unknown or malformed save', () => {
    expect(pickRestoreHash('', { hash: '', at: NOW }, NOW)).toBeNull();
    expect(pickRestoreHash('', { hash: '#nope', at: NOW }, NOW)).toBeNull();
    expect(pickRestoreHash('', { hash: 'decks', at: NOW }, NOW)).toBeNull();
    expect(pickRestoreHash('', { hash: '#decks' }, NOW)).toBeNull();
    expect(pickRestoreHash('', null, NOW)).toBeNull();
    expect(pickRestoreHash('', 'x', NOW)).toBeNull();
  });
});
