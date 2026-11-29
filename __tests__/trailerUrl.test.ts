import {describe, expect, it} from '@jest/globals';
import {firstTrailerUrl} from '../src/lib/utils/trailerUrl';

describe('provider trailers', () => {
  it('opens the provider YouTube URL unchanged', () => {
    const url = 'https://www.youtube.com/watch?v=on7JBj3WPww';
    expect(firstTrailerUrl([url])).toBe(url);
  });

  it('accepts the YouTube ID and skips invalid entries', () => {
    expect(
      firstTrailerUrl([
        '',
        'file:///video',
        'https://user@youtube.com',
        'invalid',
        ' on7JBj3WPww ',
      ]),
    ).toBe('https://www.youtube.com/watch?v=on7JBj3WPww');
    expect(firstTrailerUrl(['https://', 'bad'])).toBeUndefined();
  });

  it('accepts an at sign in the URL path', () => {
    const url = 'https://www.youtube.com/@channel/live';
    expect(firstTrailerUrl([url])).toBe(url);
  });
});
