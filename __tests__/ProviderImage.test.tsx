import 'react-native';
import {beforeEach, expect, it, jest} from '@jest/globals';
import React, {act} from 'react';
import {Image} from 'react-native';
import renderer from 'react-test-renderer';
import ProviderImage from '../src/components/ProviderImage';
import EpisodeMetadata from '../src/components/EpisodeMetadata';
import {providerManager} from '../src/lib/services/ProviderManager';
import {
  getCachedProviderPoster,
  resolveProviderPoster,
} from '../src/lib/services/ProviderArtwork';

jest.mock('../src/lib/utils/providerCacheScope', () => ({
  getProviderCacheScope: jest.fn(() => 'test-scope'),
}));
jest.mock('../src/lib/services/ProviderArtwork', () => ({
  getCachedProviderPoster: jest.fn(),
  resolveProviderPoster: jest.fn(),
}));
jest.mock('../src/lib/services/ProviderManager', () => ({
  providerManager: {getArtwork: jest.fn(), getEpisodeThumbnail: jest.fn()},
}));

const getCachedPosterMock = jest.mocked(getCachedProviderPoster);
const resolvePosterMock = jest.mocked(resolveProviderPoster);
const artworkMock = jest.mocked(providerManager.getArtwork);
const episodeThumbnailMock = jest.mocked(providerManager.getEpisodeThumbnail);

const props = {
  uri: 'https://animeunity.example/catalog.jpg',
  link: '/anime/1',
  providerValue: 'animeunity',
};

beforeEach(() => {
  jest.clearAllMocks();
  getCachedPosterMock.mockReturnValue(undefined);
  resolvePosterMock.mockResolvedValue(undefined);
  artworkMock.mockReset().mockResolvedValue({});
  episodeThumbnailMock.mockReset().mockResolvedValue(undefined);
});

it.each(['animeunity', 'streamcenter'])('uses a selected %s poster before visibility without another lookup', async providerValue => {
  const uri = 'https://image.tmdb.org/t/p/w300/selected.jpg';
  let component!: renderer.ReactTestRenderer;
  await act(async () => {
    component = renderer.create(
      <ProviderImage {...props} providerValue={providerValue} uri={uri} posterResolved shouldResolveArtwork={false} />,
    );
  });
  expect(component.root.findByType(Image).props.source.uri).toBe(uri);

  await act(async () => {
    component.update(<ProviderImage {...props} providerValue={providerValue} uri={uri} posterResolved />);
  });
  expect(component.root.findByType(Image).props.source.uri).toBe(uri);
  expect(resolvePosterMock).not.toHaveBeenCalled();
  expect(getCachedPosterMock).not.toHaveBeenCalled();
  await act(async () => component.unmount());
});

it('shows the cached preferred poster immediately and does not remount for the same URL', async () => {
  const preferred = 'https://image.tmdb.org/t/p/w300/poster.jpg';
  getCachedPosterMock.mockReturnValue({
    value: {poster: preferred},
    ageMs: 1000,
    updatedAt: Date.now(),
  });
  resolvePosterMock.mockResolvedValue(preferred);

  let component!: renderer.ReactTestRenderer;
  await act(async () => {
    component = renderer.create(
      <ProviderImage {...props} shouldResolveArtwork={false} />,
    );
  });
  const image = component.root.findByType(Image);
  expect(image.props.source.uri).toBe(preferred);

  await act(async () => {
    component.update(<ProviderImage {...props} shouldResolveArtwork />);
  });
  expect(component.root.findByType(Image)).toBe(image);
  expect(component.root.findByType(Image).props.source.uri).toBe(preferred);
  expect(resolvePosterMock).toHaveBeenCalledTimes(1);

  await act(async () => component.unmount());
});

it('updates the image source without remounting when a preferred poster resolves', async () => {
  const preferred = 'https://image.tmdb.org/t/p/w300/new.jpg';
  resolvePosterMock.mockResolvedValue(preferred);

  let component!: renderer.ReactTestRenderer;
  await act(async () => {
    component = renderer.create(
      <ProviderImage {...props} shouldResolveArtwork={false} />,
    );
  });
  const image = component.root.findByType(Image);
  expect(image.props.source.uri).toContain('placehold.jp');

  await act(async () => {
    component.update(<ProviderImage {...props} shouldResolveArtwork />);
  });
  expect(component.root.findByType(Image)).toBe(image);
  expect(image.props.source.uri).toBe(preferred);

  await act(async () => component.unmount());
});

it('does not show the previous card poster when a list cell is reused', async () => {
  getCachedPosterMock.mockImplementation((_, link) =>
    link === '/anime/1'
      ? {value: {poster: 'https://image.tmdb.org/first.jpg'}, ageMs: 0, updatedAt: 1}
      : {value: {poster: 'https://image.tmdb.org/second.jpg'}, ageMs: 0, updatedAt: 1},
  );

  let component!: renderer.ReactTestRenderer;
  await act(async () => {
    component = renderer.create(
      <ProviderImage {...props} shouldResolveArtwork={false} />,
    );
  });
  const image = component.root.findByType(Image);

  await act(async () => {
    component.update(
      <ProviderImage {...props} link="/anime/2" shouldResolveArtwork={false} />,
    );
  });
  expect(component.root.findByType(Image)).toBe(image);
  expect(image.props.source.uri).toBe('https://image.tmdb.org/second.jpg');

  await act(async () => component.unmount());
});

it('retries the same URL only after an image loading error', async () => {
  const preferred = 'https://image.tmdb.org/t/p/w300/poster.jpg';
  getCachedPosterMock.mockReturnValue({
    value: {poster: preferred},
    ageMs: 0,
    updatedAt: Date.now(),
  });
  resolvePosterMock.mockResolvedValue(preferred);

  let component!: renderer.ReactTestRenderer;
  await act(async () => {
    component = renderer.create(
      <ProviderImage {...props} shouldResolveArtwork={false} />,
    );
  });
  const originalImage = component.root.findByType(Image);
  await act(async () => {
    originalImage.props.onError({nativeEvent: {error: 'network'}});
  });
  const retriedImage = component.root.findByType(Image);
  expect(retriedImage).not.toBe(originalImage);
  expect(retriedImage.props.source.uri).toBe(preferred);
  expect(resolvePosterMock).toHaveBeenCalledWith(
    expect.objectContaining({forceRefresh: true}),
  );

  await act(async () => {
    retriedImage.props.onError({nativeEvent: {error: 'network'}});
  });
  expect(component.root.findByType(Image)).toBe(retriedImage);
  expect(resolvePosterMock).toHaveBeenCalledTimes(1);

  await act(async () => component.unmount());
});

it('keeps the catalog image for other providers', async () => {
  let component!: renderer.ReactTestRenderer;
  await act(async () => {
    component = renderer.create(
      <ProviderImage {...props} providerValue="streamingunity" />,
    );
  });
  expect(component.root.findByType(Image).props.source.uri).toBe(props.uri);
  expect(getCachedPosterMock).not.toHaveBeenCalled();
  expect(resolvePosterMock).not.toHaveBeenCalled();

  await act(async () => component.unmount());
});

it('resolves StreamCenter anime posters through StreamCenter without mixing caches', async () => {
  const link = 'https://www.animeunity.to/anime/1-example';
  const preferred = 'https://image.tmdb.org/t/p/w300/anime.jpg';
  const hints = {anilistId: 123, malId: 456, isMovie: false};
  getCachedPosterMock.mockReturnValue({
    value: {poster: preferred},
    ageMs: 0,
    updatedAt: Date.now(),
  });
  resolvePosterMock.mockResolvedValue(preferred);

  let component!: renderer.ReactTestRenderer;
  await act(async () => {
    component = renderer.create(
      <ProviderImage
        uri={props.uri}
        link={link}
        providerValue="streamcenter"
        artworkHints={hints}
      />,
    );
  });

  expect(component.root.findByType(Image).props.source.uri).toBe(preferred);
  expect(getCachedPosterMock).toHaveBeenCalledWith('streamcenter', link);
  expect(resolvePosterMock).toHaveBeenCalledWith(
    expect.objectContaining({providerValue: 'streamcenter', link, hints}),
  );

  await act(async () => component.unmount());
});

it('recognizes an encoded StreamCenter anime mirror and keeps film cards unchanged', async () => {
  const animeLink = `streamcenter:v1:meta:animeunity:${encodeURIComponent(
    JSON.stringify({url: 'https://mirror.example/anime/1'}),
  )}`;
  const filmLink = 'https://streamingunity.example/it/titles/2-example';

  let component!: renderer.ReactTestRenderer;
  await act(async () => {
    component = renderer.create(
      <ProviderImage {...props} link={animeLink} providerValue="streamcenter" />,
    );
  });
  expect(resolvePosterMock).toHaveBeenCalledWith(
    expect.objectContaining({providerValue: 'streamcenter', link: animeLink}),
  );

  jest.clearAllMocks();
  await act(async () => {
    component.update(
      <ProviderImage {...props} link={filmLink} providerValue="streamcenter" />,
    );
  });
  expect(component.root.findByType(Image).props.source.uri).toBe(props.uri);
  expect(getCachedPosterMock).not.toHaveBeenCalled();
  expect(resolvePosterMock).not.toHaveBeenCalled();

  await act(async () => component.unmount());
});

it('uses the catalog image after a cached lookup found no preferred poster', async () => {
  getCachedPosterMock.mockReturnValue({
    value: {},
    ageMs: 0,
    updatedAt: Date.now(),
  });
  let component!: renderer.ReactTestRenderer;
  await act(async () => {
    component = renderer.create(
      <ProviderImage {...props} shouldResolveArtwork={false} />,
    );
  });
  expect(component.root.findByType(Image).props.source.uri).toBe(props.uri);

  await act(async () => component.unmount());
});

it('uses the AltadefinizioneZ poster first and excludes each failing URL in order', async () => {
  const tmdb = 'https://image.tmdb.org/poster.jpg';
  const tvdb = 'https://artworks.thetvdb.com/poster.jpg';
  artworkMock.mockResolvedValueOnce({poster: tmdb}).mockResolvedValueOnce({poster: tvdb});
  const link = '/titles/7-example.html';
  let component!: renderer.ReactTestRenderer;
  await act(async () => {
    component = renderer.create(<ProviderImage {...props} providerValue="altadefinizionez" link={link} />);
  });
  expect(component.root.findByType(Image).props.source.uri).toBe(props.uri);
  expect(artworkMock).not.toHaveBeenCalled();
  const fail = async () => act(async () => {
    component.root.findByType(Image).props.onError({nativeEvent: {error: '404'}});
  });
  await fail();
  expect(artworkMock).toHaveBeenLastCalledWith({provider: 'altadefinizionez', link, fields: ['poster'], failedUrls: [props.uri]});
  expect(component.root.findByType(Image).props.source.uri).toBe(tmdb);
  await fail();
  expect(artworkMock).toHaveBeenLastCalledWith({provider: 'altadefinizionez', link, fields: ['poster'], failedUrls: [props.uri, tmdb]});
  expect(component.root.findByType(Image).props.source.uri).toBe(tvdb);
  await act(async () => component.unmount());
});

it('ignores a delayed AltadefinizioneZ poster from a reused cell', async () => {
  let resolve!: (value: {poster: string}) => void;
  artworkMock.mockReturnValueOnce(new Promise(done => {resolve = done;}));
  let component!: renderer.ReactTestRenderer;
  await act(async () => {
    component = renderer.create(<ProviderImage providerValue="altadefinizionez" link="/titles/1.html" />);
  });
  await act(async () => {
    component.update(<ProviderImage providerValue="altadefinizionez" link="/titles/2.html" uri={props.uri} />);
  });
  await act(async () => {resolve({poster: 'https://example.test/stale.jpg'});});
  expect(component.root.findByType(Image).props.source.uri).toBe(props.uri);
  await act(async () => component.unmount());
});

it('repairs an episode thumbnail using the parent title and exact episode numbers', async () => {
  const thumbnail = 'https://example.test/native.jpg';
  const replacement = 'https://example.test/fallback.jpg';
  episodeThumbnailMock.mockResolvedValueOnce(replacement);
  let component!: renderer.ReactTestRenderer;
  await act(async () => {
    component = renderer.create(<EpisodeMetadata title="Episodio" synopsis="Trama"
      thumbnail={thumbnail} accentColor="#fff"
      thumbnailRecovery={{link: '/titles/7-example.html', seasonNumber: 0, episodeNumber: 2}} />);
  });
  expect(episodeThumbnailMock).not.toHaveBeenCalled();
  await act(async () => {component.root.findByType(Image).props.onError();});
  expect(episodeThumbnailMock).toHaveBeenCalledWith({provider: 'altadefinizionez',
    link: '/titles/7-example.html', seasonNumber: 0, episodeNumber: 2, failedUrls: [thumbnail]});
  expect(component.root.findByType(Image).props.source.uri).toBe(replacement);
  await act(async () => component.unmount());
});
