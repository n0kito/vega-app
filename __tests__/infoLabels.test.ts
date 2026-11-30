import {expect, it} from '@jest/globals';
import {getInfoBadges, localizeInfoGenres, uniqueInfoLabels} from '../src/lib/utils/infoLabels';
import itTranslations from '../src/i18n/it.json';
import enTranslations from '../src/i18n/en.json';

const translateFrom = (messages: Record<string, string>) =>
  (key: string, fallback: string) => messages[key] ?? fallback;

it('localizes AnimeUnity genres from the first provider response in both languages', () => {
  const genres = [' Adventure ', 'Comedy', 'Shounen'];
  expect(localizeInfoGenres(genres, translateFrom(itTranslations)))
    .toEqual(['Avventura', 'Commedia', 'Shounen']);
  expect(localizeInfoGenres(genres, translateFrom(enTranslations)))
    .toEqual(['Adventure', 'Comedy', 'Shounen']);
  expect(getInfoBadges(localizeInfoGenres(genres, translateFrom(itTranslations)), []).badgeGenres)
    .toEqual(['Avventura', 'Commedia']);
});

it('honors genre keys, preserves custom labels and deduplicates after translation', () => {
  expect(localizeInfoGenres(
    ['Avventura', 'Adventure', 'Commedia', 'Generi indipendenti', ''],
    translateFrom(itTranslations),
    {Commedia: 'Comedy'},
  )).toEqual(['Avventura', 'Commedia', 'Generi indipendenti']);
  expect(localizeInfoGenres(['Avventura'], translateFrom(enTranslations), {Avventura: 'StreamingUnity Avventura'}))
    .toEqual(['Adventure']);
});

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
