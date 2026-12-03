import React, {useState} from 'react';
import {FlatList, Text, TouchableOpacity, View} from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import InfoDialog from './InfoDialog';
import useAdaptiveNavigation from '../lib/hooks/useAdaptiveNavigation';
import {useTranslation} from 'react-i18next';
import useThemeStore from '../lib/zustand/themeStore';
import {HOME_FONT} from './homePresentation';
import {isPerfTraceEnabled, perfTrace} from '../lib/utils/perfTrace';

type SeasonOption = {seasonValue: string; displayTitle: string};
export default function InfoSeasonPicker<T extends SeasonOption>({items, selected, onSelect}: {
  items: T[];
  selected?: T;
  onSelect: (item: T) => void;
}) {
  const [open, setOpen] = useState(false);
  const {isTabletDevice} = useAdaptiveNavigation();
  const {t} = useTranslation();
  const {primary} = useThemeStore();
  if (!items.length) {return null;}
  return (
    <>
      <TouchableOpacity accessibilityRole="button" accessibilityLabel={t('Select season')}
        accessibilityState={{expanded: open}}
        onPressIn={isPerfTraceEnabled ? () => perfTrace('season_picker_touch') : undefined}
        onPress={() => {
          perfTrace('season_picker_open_requested');
          setOpen(true);
        }}
        style={{minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12}}>
        <Text style={{flex: 1, color: 'white', fontFamily: HOME_FONT.bold, fontSize: 18}}>
          {selected?.displayTitle || items[0].displayTitle}
        </Text>
        <Ionicons name="chevron-down" color="white" size={24} />
      </TouchableOpacity>
      <InfoDialog width={420} visible={open} onClose={() => setOpen(false)}
        onShow={isPerfTraceEnabled ? () => perfTrace('season_picker_native_show') : undefined}>
        <View style={{flex: 1}}>
          <View style={{paddingHorizontal: 24, flexDirection: isTabletDevice ? 'row-reverse' : 'row', alignItems: 'center', gap: 12}}>
            <TouchableOpacity accessibilityRole="button" accessibilityLabel={t('Close')}
              onPress={() => setOpen(false)} style={{minWidth: 48, minHeight: 56, justifyContent: 'center'}}>
              <Ionicons name="close" size={28} color="white" />
            </TouchableOpacity>
            <Text style={{flex: 1, color: 'white', fontFamily: HOME_FONT.heading, fontSize: 22}}>{t('Select season')}</Text>
          </View>
          <FlatList data={items} keyExtractor={item => item.seasonValue}
            contentContainerStyle={{padding: 16, maxWidth: 840, width: '100%', alignSelf: 'center'}}
            renderItem={({item}) => {
              const active = item.seasonValue === selected?.seasonValue;
              return <TouchableOpacity accessibilityRole="radio" accessibilityState={{selected: active}}
                onPressIn={isPerfTraceEnabled ? () => perfTrace('season_option_touch') : undefined}
                onPress={() => {
                  perfTrace('season_option_press', {alreadySelected: active});
                  onSelect(item);
                  setOpen(false);
                  perfTrace('season_picker_close_requested');
                }}
                style={{minHeight: 56, paddingVertical: 12, paddingHorizontal: 12, flexDirection: 'row',
                  alignItems: 'center', gap: 12, borderRadius: 6, marginBottom: 4, overflow: 'hidden'}}>
                {active && <View pointerEvents="none" style={{position: 'absolute', top: 0, right: 0,
                  bottom: 0, left: 0, backgroundColor: primary, opacity: 0.15}} />}
                <Text style={{flex: 1, color: 'white', fontFamily: HOME_FONT.medium, fontSize: 16}}>{item.displayTitle}</Text>
                {active ? <Ionicons name="checkmark" size={24} color={primary} /> : null}
              </TouchableOpacity>;
            }} />
        </View>
      </InfoDialog>
    </>
  );
}
