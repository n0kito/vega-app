import React, {act} from 'react';
import {Image, StyleSheet} from 'react-native';
import renderer from 'react-test-renderer';
import {beforeEach, describe, it, expect, jest} from '@jest/globals';
import {fetchText, SvgAst} from 'react-native-svg';
import RemoteLogo from '../src/components/RemoteLogo';

jest.mock('react-native-svg', () => ({
  ...jest.requireActual<typeof import('react-native-svg')>('react-native-svg'),
  fetchText: jest.fn(),
  SvgAst: jest.fn(() => null),
}));

const svg = '<svg viewBox="0 0 10 10"><style>.letters {fill:#FFFFFF}</style><path class="letters" d="M0 0H10V10Z"/></svg>';
const uri = 'https://images.example/logo.svg';

beforeEach(() => {
  jest.mocked(fetchText).mockReset();
  jest.mocked(SvgAst).mockClear();
});

describe('remote SVG logos', () => {
  it('renders the original CSS fill and reports success after parsing', async () => {
    jest.mocked(fetchText).mockResolvedValue(svg);
    const onLoad = jest.fn();
    const onError = jest.fn();
    let tree!: renderer.ReactTestRenderer;
    await act(async () => {
      tree = renderer.create(<RemoteLogo align="left" uri={uri} width={380} height={80} onError={onError} onLoad={onLoad} />);
    });
    const {ast, override} = tree.root.findByType(SvgAst).props;
    const letters = ast.children.find(
      (child: unknown) => React.isValidElement<{className?: string}>(child) && child.props.className === 'letters',
    );
    expect(letters?.props.style).toMatchObject({fill: '#FFFFFF'});
    expect(override).toMatchObject({preserveAspectRatio: 'xMinYMid meet', width: 380, height: 80});
    expect(onLoad).toHaveBeenCalledTimes(1);
    expect(onError).not.toHaveBeenCalled();
    await act(async () => {tree.unmount();});
  });

  it.each(['invalid markup', 'empty logo', 'download error'])('reports %s to the fallback without reporting a load', async failure => {
    if (failure === 'download error') {
      jest.mocked(fetchText).mockRejectedValue(new Error('Unavailable'));
    } else {
      jest.mocked(fetchText).mockResolvedValue(failure === 'empty logo' ? '<svg />' : '<svg><path');
    }
    const onLoad = jest.fn();
    const onError = jest.fn();
    let tree!: renderer.ReactTestRenderer;
    await act(async () => {
      tree = renderer.create(<RemoteLogo uri={uri} width={380} height={80} onError={onError} onLoad={onLoad} />);
    });
    expect(tree.root.findAllByType(SvgAst)).toHaveLength(0);
    expect(onError).toHaveBeenCalledTimes(1);
    expect(onLoad).not.toHaveBeenCalled();
    await act(async () => {tree.unmount();});
  });

  it('ignores a late error when the next logo is already shown', async () => {
    let rejectFirst!: (reason: Error) => void;
    jest.mocked(fetchText)
      .mockImplementationOnce(() => new Promise((_, reject) => {rejectFirst = reject;}))
      .mockResolvedValueOnce(svg);
    const onLoad = jest.fn();
    const onError = jest.fn();
    let tree!: renderer.ReactTestRenderer;
    await act(async () => {
      tree = renderer.create(<RemoteLogo uri={uri} width={380} height={80} onError={onError} onLoad={onLoad} />);
    });
    await act(async () => {
      tree.update(<RemoteLogo uri="https://images.example/next.svg" width={380} height={80} onError={onError} onLoad={onLoad} />);
    });
    await act(async () => {rejectFirst(new Error('Unavailable'));});
    expect(tree.root.findByType(SvgAst).props.ast.tag).toBe('svg');
    expect(onLoad).toHaveBeenCalledTimes(1);
    expect(onError).not.toHaveBeenCalled();
    await act(async () => {tree.unmount();});
  });
});

describe('hero logo alignment', () => {
  it('fits a narrow bitmap to the left without changing the frame height and resets on URI change', async () => {
    let tree!: renderer.ReactTestRenderer;
    const onLoad = jest.fn();
    await act(async () => {tree = renderer.create(<RemoteLogo align="left" uri="a.png" width={380} height={80} onError={jest.fn()} onLoad={onLoad} />);});
    await act(async () => tree.root.findByType(Image).props.onLoad({nativeEvent: {source: {width: 200, height: 100}}}));
    expect(StyleSheet.flatten(tree.root.findByType(Image).props.style)).toMatchObject({width: 160, height: 80});
    expect(onLoad).toHaveBeenCalledTimes(1);
    await act(async () => {tree.update(<RemoteLogo align="left" uri="b.png" width={380} height={80} onError={jest.fn()} />);});
    expect(StyleSheet.flatten(tree.root.findByType(Image).props.style).width).toBe(380);
    await act(async () => {tree.unmount();});
  });
  it('keeps the existing centered layout outside the hero', async () => {
    let tree!: renderer.ReactTestRenderer;
    await act(async () => {tree = renderer.create(<RemoteLogo uri="a.png" width={380} height={80} onError={jest.fn()} />);});
    await act(async () => tree.root.findByType(Image).props.onLoad({nativeEvent: {source: {width: 200, height: 100}}}));
    expect(StyleSheet.flatten(tree.root.findByType(Image).props.style).width).toBe(380);
    await act(async () => {tree.unmount();});
  });
});
