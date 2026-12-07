import { describe, expect, it } from 'vitest';
import { frameOf } from '../orientation';

describe('viewport frame (the game is never rotated)', () => {
  it('portrait phones and tall windows are portrait', () => {
    expect(frameOf(390, 844)).toBe('portrait');
    expect(frameOf(360, 740)).toBe('portrait');
  });
  it('a phone on its side is short landscape; a desktop window is plain landscape', () => {
    expect(frameOf(844, 390)).toBe('landscape-short');
    expect(frameOf(1280, 800)).toBe('landscape');
  });
});
