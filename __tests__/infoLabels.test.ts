import {expect, it} from '@jest/globals';
import {getInfoBadges, uniqueInfoLabels} from '../src/lib/utils/infoLabels';

it('shows a localized genre once and keeps distinct provider tags', () => {
  expect(
    getInfoBadges(
      ['Avventura', 'Fantasy'],
      ['  avventura ', 'FANTASY', 'Film tratti da libri', 'Avvincente', 'Famiglia'],
    ),
  ).toEqual({
    badgeGenres: ['Avventura', 'Fantasy'],
    badgeTags: ['Film tratti da libri', 'Avvincente', 'Famiglia'],
  });
});

it('fills the badge limits after dropping empty and duplicate labels', () => {
  expect(
    getInfoBadges(
      [' ', 'Drammatico', 'DRAMMATICO', 'Crime', 'Thriller'],
      ['In corso', 'in  corso', 'Crime', 'Miniserie', 'Classico', 'Internazionale'],
    ),
  ).toEqual({
    badgeGenres: ['Drammatico', 'Crime'],
    badgeTags: ['In corso', 'Miniserie', 'Classico'],
  });
});

it('keeps the order and display spelling of the complete genre list in details', () => {
  expect(uniqueInfoLabels([' Crime ', '', 'Ｃｒｉｍｅ', 'Fantascienza', 'Thriller']))
    .toEqual(['Crime', 'Fantascienza', 'Thriller']);
});
