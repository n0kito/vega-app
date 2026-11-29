import React, {act} from 'react';
import renderer from 'react-test-renderer';
import {AppState, Text, TouchableOpacity} from 'react-native';
import {afterEach, beforeEach, describe, expect, it, jest} from '@jest/globals';
import ScrollList from '../src/screens/ScrollList';
import {providerManager} from '../src/lib/services/ProviderManager';
import type {Post} from '../src/lib/providers/types';
import ArchiveFilterModal from '../src/components/ArchiveFilterModal';
import ProviderImage from '../src/components/ProviderImage';
const mockNavigate = jest.fn();
let mockFocused = true;
const originalAppState = AppState.currentState;
jest.mock('react-native-safe-area-context', () => ({
  SafeAreaView: require('react-native').View,
}));
jest.mock('../src/lib/services/ProviderManager', () => ({
  providerManager: {
    getPosts: jest.fn(),
    getArchiveFilters: () => ({title: true}),
  },
}));
jest.mock('../src/lib/zustand/contentStore', () => ({
  __esModule: true,
  default: (select: any) => select({provider: {value: 'streamingunity'}}),
}));
jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({navigate: mockNavigate, goBack: jest.fn()}),
  useIsFocused: () => mockFocused,
}));
jest.mock('../src/components/ArchiveFilterModal', () => () => null);
jest.mock('../src/components/Skeleton', () => () => null);
jest.mock('../src/components/ProviderImage', () => () => null);
jest.mock('../src/lib/storage', () => ({
  settingsStorage: {getListViewType: () => 1, setListViewType: jest.fn()},
}));
jest.mock('@shopify/flash-list', () => ({
  FlashList: (props: any) =>
    require('react').createElement('List', props, [
      props.ListFooterComponent,
      props.ListEmptyComponent,
    ]),
}));
jest.mock('react-i18next', () => ({
  useTranslation: () => ({t: (key: string, options?: {date?: string}) =>
    options?.date ? `${key} ${options.date}` : key}),
}));
const request = jest.mocked(providerManager.getPosts);
const props = (filter: string) =>
  ({
    route: {
      params: {title: 'Catalog', filter, providerValue: 'streamingunity'},
    },
  }) as any;
const post = {title: 'Title', link: '/title', image: '/poster', variants: []};
const flush = async () => {
  await act(async () => {
    jest.advanceTimersByTime(350);
  });
};
describe('Catalog, archive and calendar presentation', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.useFakeTimers();
    jest.setSystemTime(new Date('2026-11-30T10:00:00+01:00'));
    mockFocused = true;
    jest.spyOn(console, 'error').mockImplementation(() => {});
  });
  afterEach(() => {
    AppState.currentState = originalAppState;
    jest.useRealTimers();
    jest.restoreAllMocks();
  });
  it('fits measured tablet space, preserves image and Info parameters and switches to list', async () => {
    request.mockResolvedValue([post]);
    let tree!: renderer.ReactTestRenderer;
    await act(async () => {
      tree = renderer.create(<ScrollList {...props('latest')} />);
    });
    await flush();
    for (const width of [340, 700, 1100]) {
      await act(async () => {
        tree.root
          .findByProps({testID: 'catalog-viewport'})
          .props.onLayout({nativeEvent: {layout: {width}}});
      });
      const list = tree.root.findByType('List' as any);
      const cell = list.props.renderItem({item: post});
      expect(
        cell.props.style.width * list.props.numColumns,
      ).toBeLessThanOrEqual(width);
      expect(list.props.numColumns).toBeGreaterThanOrEqual(width > 600 ? 4 : 3);
      cell.props.onPress();
      expect(mockNavigate).toHaveBeenLastCalledWith(
        'Info',
        expect.objectContaining({
          link: post.link,
          poster: post.image,
          provider: 'streamingunity',
          variants: [],
        }),
      );
    }
    await act(async () => {
      tree.root
        .findAllByType(TouchableOpacity)
        .find(x => x.props.accessibilityLabel === 'Show list')!
        .props.onPress();
    });
    expect(tree.root.findByType('List' as any).props.numColumns).toBe(1);
    await act(async () => {
      tree.unmount();
    });
  });
  it('ignores an obsolete request after applying filters and reloads an unchanged selection', async () => {
    let resolveOld!: (value: any) => void;
    request.mockImplementationOnce(
      () =>
        new Promise(resolve => {
          resolveOld = resolve;
        }),
    );
    request.mockResolvedValue([post]);
    let tree!: renderer.ReactTestRenderer;
    await act(async () => {
      tree = renderer.create(<ScrollList {...props('archive')} />);
    });
    await flush();
    const selection = {genres: [], title: 'new'};
    await act(async () => {
      tree.root.findByType(ArchiveFilterModal).props.onApply(selection);
    });
    await flush();
    await act(async () => {
      resolveOld([{...post, link: '/stale'}]);
    });
    expect(tree.root.findByType('List' as any).props.data).toEqual([post]);
    expect(request.mock.calls[1][0]).toEqual(
      expect.objectContaining({filter: 'archive?title=new', page: 1}),
    );
    await act(async () => {
      tree.root.findByType(ArchiveFilterModal).props.onApply(selection);
    });
    await flush();
    expect(request).toHaveBeenCalledTimes(3);
    expect(tree.root.findByType('List' as any).props.data).toEqual([post]);
    await act(async () => {
      tree.unmount();
    });
  });
  it('groups calendar days, adapts its rows and retries a failed calendar request', async () => {
    request
      .mockRejectedValueOnce(new Error('network'))
      .mockResolvedValue(
        Array.from({length: 8}, (_, i) => ({
          ...post,
          link: '/' + i,
          day: i < 7 ? 'monday' : 'tuesday',
        })),
      );
    let tree!: renderer.ReactTestRenderer;
    await act(async () => {
      tree = renderer.create(<ScrollList {...props('calendar')} />);
    });
    await flush();
    expect(
      tree.root
        .findAllByType(Text)
        .some(x => x.props.children === 'Failed to load content'),
    ).toBe(true);
    await act(async () => {
      tree.root.findAllByType(TouchableOpacity).at(-1)!.props.onPress();
    });
    await flush();
    await act(async () => {
      tree.root
        .findByProps({testID: 'catalog-viewport'})
        .props.onLayout({nativeEvent: {layout: {width: 1100}}});
    });
    expect(tree.root.findAllByType(ProviderImage)).toHaveLength(7);
    await act(async () => {
      tree.root.findAllByType(TouchableOpacity)
        .find(button => button.props.accessibilityLabel === 'Tuesday')!.props.onPress();
    });
    expect(tree.root.findAllByType(ProviderImage)).toHaveLength(1);
    expect(request.mock.calls.map(x => x[0].page)).toEqual([1, 1]);
    await act(async () => {
      tree.unmount();
    });
  });

  it('shows Rome dates and refreshes release badges without resetting the selected day', async () => {
    AppState.currentState = 'active';
    const release = (title: string, calendar: Partial<NonNullable<Post['calendar']>>): Post => ({
      ...post, title, day: 'monday', calendar: {
        releaseTime: '2026-11-29T23:30:00Z', airedEpisodes: [],
        isAired: false, isNextAiring: false, isLate: false, isDailyRelease: false,
        ...calendar,
      },
    });
    const monday = release('Today release', {isNextAiring: true});
    const tuesday = release('Following day', {releaseTime: '2026-12-01T15:30:00+01:00', isLate: true});
    const undated = release('Undated release', {releaseTime: undefined});
    request.mockResolvedValueOnce([tuesday, monday, undated]).mockResolvedValue([
      {...tuesday, calendar: {...tuesday.calendar!, isLate: false, isAired: true}},
      monday,
      undated,
    ]);
    let tree!: renderer.ReactTestRenderer;
    await act(async () => {
      tree = renderer.create(<ScrollList {...props('calendar')} />);
    });
    await flush();
    const hasText = (value: string) => tree.root.findAllByType(Text).some(text => text.props.children === value);
    const selectDay = (label: string) => tree.root.findAllByType(TouchableOpacity)
      .find(button => button.props.accessibilityLabel === label)!.props.onPress();
    expect(hasText('Today release')).toBe(true);
    expect(hasText('00:30 · Calendar next')).toBe(true);
    expect(hasText('Following day')).toBe(false);
    await act(async () => selectDay('Tuesday 01/12'));
    expect(hasText('15:30 · Calendar late')).toBe(true);
    expect(request).toHaveBeenCalledTimes(1);
    await act(async () => jest.advanceTimersByTime(60_000));
    expect(hasText('15:30 · Calendar available')).toBe(true);
    await act(async () => selectDay('Calendar undated'));
    expect(hasText('Undated release')).toBe(true);
    await act(async () => {
      mockFocused = false;
      tree.update(<ScrollList {...props('calendar')} />);
    });
    await act(async () => jest.advanceTimersByTime(120_000));
    expect(request).toHaveBeenCalledTimes(2);
    await act(async () => tree.unmount());
  });

  it('shows the Rome pause-end date separately from release time and shades only the poster', async () => {
    const calendar = {
      releaseTime: '2026-11-30T16:00:00+01:00', pausedUntil: '2026-11-29T23:00:00Z',
      airedEpisodes: [], isAired: false, isNextAiring: false, isLate: false, isDailyRelease: false,
    };
    request.mockResolvedValue([
      {...post, title: 'Psyren', calendar},
      {...post, title: 'Unknown pause date', link: '/unknown', calendar: {...calendar, pausedUntil: 'invalid'}},
      {...post, title: 'Aired', link: '/aired', calendar: {...calendar, pausedUntil: undefined, isAired: true}},
    ]);
    let tree!: renderer.ReactTestRenderer;
    await act(async () => {
      tree = renderer.create(<ScrollList {...props('calendar')} />);
    });
    await flush();
    const texts = tree.root.findAllByType(Text).map(text => text.props.children);
    expect(texts).toEqual(expect.arrayContaining([
      '16:00', 'Calendar paused until 30/11', '16:00 · Calendar paused', '16:00 · Calendar available',
    ]));
    const shades = tree.root.findAllByProps({testID: 'calendar-paused-poster-shade'});
    expect(shades.filter(node => typeof node.type === 'string')).toHaveLength(2);
    const card = tree.root.findAllByType(TouchableOpacity).find(button =>
      button.findAllByType(Text).some(text => text.props.children === 'Psyren'));
    card!.props.onPress();
    expect(mockNavigate).toHaveBeenCalledWith('Info', expect.objectContaining({link: post.link}));
    await act(async () => tree.unmount());
  });
});
