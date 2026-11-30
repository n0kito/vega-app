import React, {act, useState} from 'react';
import {Animated, Text, TouchableOpacity} from 'react-native';
import renderer from 'react-test-renderer';
import {expect, it} from '@jest/globals';
import InfoAdaptiveLayout, {getInfoArtworkHeight} from '../src/components/InfoAdaptiveLayout';

it('caps landscape artwork against the scroll viewport above the fixed actions', () => {
  expect(getInfoArtworkHeight(806, true, 560)).toBe(280);
  expect(getInfoArtworkHeight(806, true, 560, 1.3)).toBe(246);
  expect(getInfoArtworkHeight(806, true, 360)).toBe(220);
  expect(getInfoArtworkHeight(567, true, 680)).toBe(319);
  expect(getInfoArtworkHeight(800, true)).toBe(450);
  expect(getInfoArtworkHeight(390, false)).toBe(585);
  expect(getInfoArtworkHeight(390, false, undefined, 1.3)).toBe(585);
});

it('retains selected content state and a single CTA across repeated rotation', async () => {
  function StatefulEpisodes() {
    const [season, setSeason] = useState(1);
    return <TouchableOpacity testID="season" onPress={() => setSeason(2)}><Text>{season}</Text></TouchableOpacity>;
  }
  const scrollY = new Animated.Value(0);
  const render = (landscape: boolean) => <InfoAdaptiveLayout landscape={landscape}
    scrollY={scrollY} toolbarHeight={56} summary={<Text>Summary</Text>}
    background={null} tabs={<Text>Episodes</Text>} footer={<Text testID="cta">Play</Text>}>
    <StatefulEpisodes />
  </InfoAdaptiveLayout>;
  let tree: renderer.ReactTestRenderer;
  await act(async () => {tree = renderer.create(render(false));});
  await act(async () => {tree.root.findByProps({testID: 'season'}).props.onPress();});
  for (const landscape of [true, false, true]) {
    await act(async () => {tree.update(render(landscape));});
    expect(tree!.root.findByType(StatefulEpisodes).findByType(Text).props.children).toBe(2);
    expect(tree!.root.findAllByType(Text).filter(node => node.props.testID === 'cta')).toHaveLength(1);
  }
  await act(async () => {tree.unmount();});
});
