import React from 'react';
import {afterEach, beforeEach, describe, expect, it, jest} from '@jest/globals';
import {BackHandler, Modal, StyleSheet, View} from 'react-native';
import renderer, {act} from 'react-test-renderer';
import ArchiveFilterModal from '../src/components/ArchiveFilterModal';
import VegaDropdown from '../src/components/VegaDropdown';
import {VegaMenuHost, type VegaMenuHandle} from '../src/components/VegaMenu';
import {placeVegaMenu} from '../src/components/vegaMenuPlacement';

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({top: 0, bottom: 0, left: 0, right: 0}),
}));
jest.mock('react-i18next', () => ({
  useTranslation: () => ({t: (key: string) => key}),
}));

type Measure = (x: number, y: number, width: number, height: number) => void;
const nativeMethods = jest.requireActual<{
  default: {measureInWindow: (callback: Measure) => void};
}>('react-native/jest/MockNativeMethods').default;

function measureAnchor(label: string, run: (callback: Measure) => void) {
  jest.mocked(nativeMethods.measureInWindow).mockImplementation(function (
    this: {props?: {accessibilityLabel?: string}},
    callback,
  ) {
    if (this.props?.accessibilityLabel === label) {
      run(callback);
    } else {
      measureHost(callback);
    }
  });
}

const host = {x: 0, y: 24, width: 360, height: 680};
const options = [
  {label: 'First', value: '1'},
  {label: 'Second', value: '2'},
];

function measureHost(callback: Measure) {
  callback(host.x, host.y, host.width, host.height);
}

function button(tree: renderer.ReactTestRenderer, label: string) {
  return tree.root
    .findAllByProps({accessibilityLabel: label})
    .find(item => typeof item.props.onPress === 'function')!;
}

function choices(tree: renderer.ReactTestRenderer) {
  const byHandler = new Map();
  tree.root.findAllByProps({accessibilityRole: 'radio'}).forEach(node => {
    if (typeof node.props.onPress === 'function') {
      byHandler.set(node.props.onPress, node);
    }
  });
  return [...byHandler.values()];
}

describe('Vega menus', () => {
  beforeEach(() => {
    jest.spyOn(global, 'requestAnimationFrame').mockImplementation(() => 1);
  });

  afterEach(() => {
    jest.mocked(nativeMethods.measureInWindow).mockReset();
    jest.restoreAllMocks();
  });

  it('positions relative to the host, opens above the anchor and reserves the footer', () => {
    const anchor = {x: 235, y: 580, width: 112, height: 48};
    expect(placeVegaMenu(host, anchor, 260, 150, {bottom: 64})).toEqual({
      left: 87,
      width: 260,
      bottom: 128,
      maxHeight: 150,
    });
    expect(placeVegaMenu(host, {...anchor, y: 100}, 460, 100, {})).toEqual({
      left: 8,
      width: 344,
      top: 128,
      maxHeight: 100,
    });
  });

  it('keeps a short host usable and declines an anchor hidden beyond the viewport', () => {
    const shallow = {x: 0, y: 0, width: 240, height: 110};
    expect(
      placeVegaMenu(
        shallow,
        {x: 20, y: 30, width: 100, height: 50},
        200,
        100,
        {},
      ),
    ).toMatchObject({top: 8, maxHeight: 94});
    expect(
      placeVegaMenu(
        shallow,
        {x: 20, y: 140, width: 100, height: 48},
        200,
        100,
        {},
      ),
    ).toBeNull();
  });

  it('waits for a fresh measure, ignores a cancelled request and selects once', async () => {
    const anchorMeasurements: Measure[] = [];
    measureAnchor('Provider Cast', callback =>
      anchorMeasurements.push(callback),
    );
    const handle = React.createRef<VegaMenuHandle>();
    const onChange = jest.fn();
    let tree!: renderer.ReactTestRenderer;
    await act(async () => {
      tree = renderer.create(
        <VegaMenuHost ref={handle} nativeDialog>
          <VegaDropdown
            label="Provider Cast"
            data={options}
            value="1"
            onChange={onChange}
          />
        </VegaMenuHost>,
      );
    });
    await act(async () => button(tree, 'Provider Cast').props.onPress());
    expect(choices(tree)).toHaveLength(0);
    await act(async () => {
      expect(handle.current?.dismiss(false)).toBe(true);
    });
    await act(async () => button(tree, 'Provider Cast').props.onPress());
    await act(async () => anchorMeasurements[0](210, 580, 124, 48));
    expect(choices(tree)).toHaveLength(0);
    await act(async () => anchorMeasurements[1](210, 230, 124, 48));
    expect(tree.root.findAllByType(Modal)).toHaveLength(0);
    const menu = tree.root
      .findAllByType(View)
      .find(node => node.props.testID === 'vega-menu-panel');
    expect(menu?.props.style[1]).toMatchObject({top: 258});
    expect(choices(tree)[0].props.accessibilityState.selected).toBe(true);
    const select = choices(tree)[1].props.onPress;
    await act(async () => {
      select();
      select();
    });
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith(options[1]);
    expect(choices(tree)).toHaveLength(0);
    await act(async () => tree.unmount());
  });

  it('lets system Back and a separate source removal action close the menu independently of selection', async () => {
    const onChange = jest.fn();
    const onRemove = jest.fn();
    const sourceUrl = 'https://raw.githubusercontent.com/example/vega-providers/refs/heads/main';
    measureAnchor('Source', callback => callback(180, 200, 140, 48));
    const back = jest.spyOn(BackHandler, 'addEventListener');
    let tree!: renderer.ReactTestRenderer;
    await act(async () => {
      tree = renderer.create(
        <VegaMenuHost>
          <VegaDropdown
            label="Source"
            data={options}
            value="1"
            onChange={onChange}
            getDetail={item =>
              item.value === '1'
                ? sourceUrl
                : 'https://raw.githubusercontent.com/another/vega-providers/refs/heads/main'
            }
            getTrailingAction={item =>
              item.value === '2'
                ? {label: 'Remove second', onPress: onRemove}
                : undefined
            }
          />
        </VegaMenuHost>,
      );
    });
    const trigger = button(tree, 'Source');
    expect(trigger.props.accessibilityValue).toEqual({text: 'First'});
    expect(tree.root.findAllByProps({children: sourceUrl})).toHaveLength(0);
    await act(async () => trigger.props.onPress());
    expect(button(tree, `First, ${sourceUrl}`).props.accessibilityState.selected).toBe(true);
    expect(tree.root.findAllByProps({children: sourceUrl}).length).toBeGreaterThan(0);
    const handler = back.mock.calls.at(-1)?.[1];
    await act(async () => {
      expect(handler?.()).toBe(true);
    });
    expect(choices(tree)).toHaveLength(0);
    expect(handler?.()).toBe(false);
    expect(tree.root.findAllByProps({children: sourceUrl})).toHaveLength(0);
    await act(async () => button(tree, 'Source').props.onPress());
    await act(async () => button(tree, 'Remove second').props.onPress());
    expect(onRemove).toHaveBeenCalledTimes(1);
    expect(onChange).not.toHaveBeenCalled();
    expect(choices(tree)).toHaveLength(0);
    await act(async () => tree.unmount());
  });

  it('gives NativeWind static styles for the trigger and full-width radio targets', async () => {
    measureAnchor('Source', callback => callback(180, 200, 140, 48));
    let tree!: renderer.ReactTestRenderer;
    await act(async () => {
      tree = renderer.create(
        <VegaMenuHost>
          <VegaDropdown label="Source" data={options} value="2" onChange={jest.fn()} />
        </VegaMenuHost>,
      );
    });
    const trigger = button(tree, 'Source');
    expect(StyleSheet.flatten(trigger.props.style)).toMatchObject({
      minHeight: 48, flexDirection: 'row', borderWidth: 1,
    });
    await act(async () => trigger.props.onPress());
    const radios = choices(tree);
    expect(radios).toHaveLength(2);
    for (const row of radios) {
      expect(StyleSheet.flatten(row.props.style)).toMatchObject({
        flex: 1, minHeight: 48, flexDirection: 'row',
      });
    }
    expect(radios[1].props.accessibilityState.selected).toBe(true);
    await act(async () => tree.unmount());
  });

  it('closes the year selector before the enclosing archive dialog on native Back', async () => {
    const onClose = jest.fn();
    const onApply = jest.fn();
    measureAnchor('Year', callback => callback(32, 200, 300, 48));
    let tree!: renderer.ReactTestRenderer;
    await act(async () => {
      tree = renderer.create(
        <ArchiveFilterModal
          visible
          filters={{year: {key: 'year', type: 'number', values: [2025, 2026]}}}
          value={{genres: []}}
          onClose={onClose}
          onApply={onApply}
          primary="#ff640a"
        />,
      );
    });
    await act(async () => button(tree, 'Year').props.onPress());
    expect(tree.root.findAllByType(Modal)).toHaveLength(1);
    expect(choices(tree)).toHaveLength(3);
    await act(async () => tree.root.findByType(Modal).props.onRequestClose());
    expect(choices(tree)).toHaveLength(0);
    expect(onClose).not.toHaveBeenCalled();
    await act(async () => tree.root.findByType(Modal).props.onRequestClose());
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onApply).not.toHaveBeenCalled();
    await act(async () => tree.unmount());
  });
});
