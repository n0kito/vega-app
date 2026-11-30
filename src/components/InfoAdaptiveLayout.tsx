import React, {useEffect, useRef} from 'react';
import {Animated, ScrollView, View} from 'react-native';

export function getInfoArtworkHeight(
  width: number,
  tablet: boolean,
  landscapeViewportHeight?: number,
  fontScale = 1,
) {
  const artworkHeight = (Number.isFinite(width) && width > 0 ? width : 390) * (tablet ? 9 / 16 : 3 / 2);
  if (landscapeViewportHeight === undefined) {
    return Math.round(artworkHeight);
  }
  // Leave room for the larger synopsis and controls while retaining space for the artwork.
  const extraTextSpace = 112 * Math.max(0, fontScale - 1);
  const heightLimit = Math.max(220, landscapeViewportHeight / 2 - extraTextSpace);
  return Math.round(Math.min(artworkHeight, heightLimit));
}

// Keep the same component tree across rotation so season/search state survives.
export default function InfoAdaptiveLayout({landscape, summary, children, tabs, footer, background, scrollY, toolbarHeight, refreshControl, onScrollStart, onSummaryViewportHeight}: {
  landscape: boolean;
  summary: React.ReactNode;
  children: React.ReactNode;
  tabs: React.ReactNode;
  footer: React.ReactNode;
  background: React.ReactNode;
  scrollY: Animated.Value;
  toolbarHeight: number;
  refreshControl?: React.ComponentProps<typeof ScrollView>['refreshControl'];
  onScrollStart?: () => void;
  onSummaryViewportHeight?: (height: number) => void;
}) {
  const pageRef = useRef<ScrollView>(null);
  const summaryRef = useRef<ScrollView>(null);
  const assetsRef = useRef<ScrollView>(null);
  useEffect(() => {
    // A disabled scroller must not retain an offset from the other layout.
    if (landscape) {
      pageRef.current?.scrollTo({y: 0, animated: false});
      scrollY.setValue(0);
    } else {
      summaryRef.current?.scrollTo({y: 0, animated: false});
      assetsRef.current?.scrollTo({y: 0, animated: false});
    }
  }, [landscape, scrollY]);
  return <View style={{flex: 1, backgroundColor: 'black', paddingTop: landscape ? toolbarHeight : 0}}>
    {!landscape && background}
    <Animated.ScrollView ref={pageRef} showsVerticalScrollIndicator={false} scrollEnabled={!landscape}
      contentContainerStyle={landscape ? {height: '100%'} : {flexGrow: 1}}
      onScroll={Animated.event([{nativeEvent: {contentOffset: {y: scrollY}}}], {useNativeDriver: true})}
      onScrollBeginDrag={onScrollStart} onMomentumScrollBegin={onScrollStart}
      scrollEventThrottle={16} refreshControl={landscape ? undefined : refreshControl}>
      <View style={{flexDirection: landscape ? 'row' : 'column', flex: landscape ? 1 : undefined}}>
        <View style={{width: landscape ? '63%' : '100%'}}>
          <ScrollView ref={summaryRef} showsVerticalScrollIndicator={false} scrollEnabled={landscape} style={{flex: landscape ? 1 : undefined}}
            onLayout={landscape && onSummaryViewportHeight
              ? event => onSummaryViewportHeight(event.nativeEvent.layout.height)
              : undefined}
            onScrollBeginDrag={onScrollStart} onMomentumScrollBegin={onScrollStart}
            refreshControl={landscape ? refreshControl : undefined}>
            {landscape && background}
            {summary}
          </ScrollView>
          {landscape && footer}
        </View>
        <View style={{width: landscape ? '37%' : '100%'}}>
          {tabs}
          <ScrollView ref={assetsRef} showsVerticalScrollIndicator={false} scrollEnabled={landscape}>
          {children}
          <View style={{height: 32, backgroundColor: 'black'}} />
          </ScrollView>
        </View>
      </View>
    </Animated.ScrollView>
    {!landscape && footer}
  </View>;
}
