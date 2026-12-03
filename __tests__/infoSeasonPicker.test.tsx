import React, {act} from 'react';
import renderer from 'react-test-renderer';
import {TouchableOpacity} from 'react-native';
import {afterEach, expect, it, jest} from '@jest/globals';
import InfoSeasonPicker from '../src/components/InfoSeasonPicker';

jest.mock('react-i18next', () => ({useTranslation: () => ({t: (key: string) => key})}));
jest.mock('../src/components/InfoDialog', () => ({
  __esModule: true,
  default: ({visible, children}: {visible: boolean; children: React.ReactNode}) =>
    visible ? children : null,
}));

const items = [
  {seasonValue: '1', displayTitle: 'Season 1'},
  {seasonValue: '2', displayTitle: 'Season 2'},
];

afterEach(() => {jest.useRealTimers();});

it('closes the picker before applying a season and then releases preloading', () => {
  jest.useFakeTimers();
  const onSelect = jest.fn();
  const onInteractionChange = jest.fn();
  let tree!: renderer.ReactTestRenderer;
  act(() => {
    tree = renderer.create(<InfoSeasonPicker items={items} selected={items[0]}
      onSelect={onSelect} onInteractionChange={onInteractionChange} />);
  });
  const buttons = () => tree.root.findAllByType(TouchableOpacity);
  act(() => buttons().find(node => node.props.accessibilityRole === 'button')?.props.onPress());
  expect(onInteractionChange.mock.calls).toEqual([[true]]);
  const second = buttons().filter(node => node.props.accessibilityRole === 'radio')[1];
  act(() => second.props.onPress());
  expect(buttons().filter(node => node.props.accessibilityRole === 'radio')).toHaveLength(0);
  expect(onSelect).not.toHaveBeenCalled();
  expect(onInteractionChange.mock.calls).toEqual([[true]]);

  act(() => jest.runOnlyPendingTimers());
  expect(onSelect).not.toHaveBeenCalled();
  act(() => jest.runOnlyPendingTimers());
  expect(onSelect.mock.calls).toEqual([[items[1]]]);
  expect(onInteractionChange.mock.calls).toEqual([[true], [false]]);
  act(() => tree.unmount());
});
