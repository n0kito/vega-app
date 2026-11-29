import VegaModal from './VegaModal';
import React, {useEffect, useMemo, useState} from 'react';
import {
  ScrollView,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import {HOME_FONT} from './homePresentation';
import Ionicons from '@expo/vector-icons/Ionicons';
import Dropdown from './VegaDropdown';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {useTranslation} from 'react-i18next';
import type {ArchiveFilterOption, ArchiveFilters} from '../lib/providers/types';
import {
  ArchiveFilterSelection,
  createEmptyArchiveFilterSelection,
} from '../lib/utils/archiveFilters';

interface ArchiveFilterModalProps {
  visible: boolean;
  filters: ArchiveFilters;
  value: ArchiveFilterSelection;
  primary: string;
  onApply: (selection: ArchiveFilterSelection) => void;
  onClose: () => void;
}

type DropdownItem = {label: string; value: string};

const getOptionValue = (option: ArchiveFilterOption): string =>
  String(option.value ?? option.id ?? option.providerValue ?? '').trim();

const ArchiveFilterModal = ({
  visible,
  filters,
  value,
  primary,
  onApply,
  onClose,
}: ArchiveFilterModalProps): React.ReactElement => {
  const {t} = useTranslation();
  const insets = useSafeAreaInsets();
  const [draft, setDraft] = useState<ArchiveFilterSelection>(value);

  useEffect(() => {
    if (visible) {
      setDraft({...value, genres: [...value.genres]});
    }
  }, [value, visible]);

  const buildDropdownItems = (key: string): DropdownItem[] => {
    const definition = filters[key];
    if (!Array.isArray(definition)) {
      return [];
    }
    return definition
      .map(option => ({
        label: t(
          option.titleKey ||
            option.title ||
            option.name ||
            getOptionValue(option),
        ),
        value: getOptionValue(option),
      }))
      .filter(item => !!item.value);
  };

  const yearItems = useMemo<DropdownItem[]>(() => {
    const definition = filters.year;
    if (Array.isArray(definition) || !definition?.values) {
      return [];
    }
    return definition.values.map(year => ({
      label: String(year),
      value: String(year),
    }));
  }, [filters.year]);

  const genres = Array.isArray(filters.genres) ? filters.genres : [];
  const toggleGenre = (genre: string) => {
    setDraft(current => ({
      ...current,
      genres: current.genres.includes(genre)
        ? current.genres.filter(item => item !== genre)
        : [...current.genres, genre],
    }));
  };

  const renderDropdown = (
    key: 'order' | 'status' | 'type' | 'season',
    labelKey: string,
  ) => {
    const data = buildDropdownItems(key);
    if (data.length === 0) {
      return null;
    }
    return (
      <View className="mb-4">
        <Text
          style={{fontFamily: HOME_FONT.regular}}
          className="text-gray-300 text-sm mb-2">
          {t(labelKey)}
        </Text>
        <Dropdown
          data={[{label: t('Any'), value: ''}, ...data]}
          labelField="label"
          valueField="value"
          value={draft[key] || ''}
          placeholder={t('Any')}
          onChange={item =>
            setDraft(current => ({...current, [key]: item.value || undefined}))
          }
          style={{
            backgroundColor: '#262626',
            borderRadius: 0,
            paddingHorizontal: 12,
            minHeight: 44,
          }}
          containerStyle={{backgroundColor: '#262626', borderRadius: 0}}
          selectedTextStyle={{
            color: 'white',
            fontFamily: HOME_FONT.regular,
            fontSize: 14,
          }}
          placeholderStyle={{
            color: '#a3a3a3',
            fontFamily: HOME_FONT.regular,
            fontSize: 14,
          }}
          itemTextStyle={{
            color: 'white',
            fontFamily: HOME_FONT.regular,
            fontSize: 14,
          }}
          itemContainerStyle={{backgroundColor: '#262626'}}
          activeColor="#3A3A3A"
          iconStyle={{tintColor: 'white'}}
        />
      </View>
    );
  };

  return (
    <VegaModal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onClose}>
      <View className="flex-1 bg-black/80 justify-end">
        <View
          className="max-h-[90%] px-5 pt-5"
          style={{
            backgroundColor: '#23252b',
            width: '100%',
            maxWidth: 720,
            alignSelf: 'center',
            paddingBottom: Math.max(32, insets.bottom + 12),
          }}>
          <View className="flex-row items-center justify-between mb-4">
            <Text
              style={{
                color: 'white',
                fontFamily: HOME_FONT.heading,
                fontSize: 22,
              }}>
              {t('Filters')}
            </Text>
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel={t('Close')}
              onPress={onClose}
              style={{
                minWidth: 48,
                minHeight: 48,
                alignItems: 'center',
                justifyContent: 'center',
              }}>
              <Ionicons name="close" size={24} color="white" />
            </TouchableOpacity>
          </View>
          <ScrollView
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}>
            {filters.title ? (
              <View className="mb-4">
                <Text
                  style={{fontFamily: HOME_FONT.regular}}
                  className="text-gray-300 text-sm mb-2">
                  {t('Title')}
                </Text>
                <TextInput
                  style={{fontFamily: HOME_FONT.regular}}
                  value={draft.title || ''}
                  onChangeText={title =>
                    setDraft(current => ({
                      ...current,
                      title: title || undefined,
                    }))
                  }
                  placeholder={t('Search by title')}
                  placeholderTextColor="#737373"
                  className="bg-[#262626] text-white px-3 py-3"
                />
              </View>
            ) : null}
            {Array.isArray(filters.year) || yearItems.length === 0 ? null : (
              <View className="mb-4">
                <Text
                  style={{fontFamily: HOME_FONT.regular}}
                  className="text-gray-300 text-sm mb-2">
                  {t('Year')}
                </Text>
                <Dropdown
                  data={[{label: t('Any'), value: ''}, ...yearItems]}
                  labelField="label"
                  valueField="value"
                  value={draft.year || ''}
                  placeholder={t('Any')}
                  onChange={item =>
                    setDraft(current => ({
                      ...current,
                      year: item.value || undefined,
                    }))
                  }
                  style={{
                    backgroundColor: '#262626',
                    borderRadius: 0,
                    paddingHorizontal: 12,
                    minHeight: 44,
                  }}
                  containerStyle={{backgroundColor: '#262626', borderRadius: 0}}
                  selectedTextStyle={{
                    color: 'white',
                    fontFamily: HOME_FONT.regular,
                    fontSize: 14,
                  }}
                  placeholderStyle={{
                    color: '#a3a3a3',
                    fontFamily: HOME_FONT.regular,
                    fontSize: 14,
                  }}
                  itemTextStyle={{
                    color: 'white',
                    fontFamily: HOME_FONT.regular,
                    fontSize: 14,
                  }}
                  itemContainerStyle={{backgroundColor: '#262626'}}
                  activeColor="#3A3A3A"
                  iconStyle={{tintColor: 'white'}}
                />
              </View>
            )}
            {renderDropdown('order', 'Order')}
            {renderDropdown('status', 'Status')}
            {renderDropdown('type', 'Type')}
            {renderDropdown('season', 'Season')}
            {genres.length > 0 ? (
              <View className="mb-4">
                <Text
                  style={{fontFamily: HOME_FONT.regular}}
                  className="text-gray-300 text-sm mb-2">
                  {t('Genre')}
                </Text>
                <View className="flex-row flex-wrap gap-2">
                  {genres.map(option => {
                    const genre = getOptionValue(option);
                    const selected = draft.genres.includes(genre);
                    return (
                      <TouchableOpacity
                        key={genre}
                        onPress={() => toggleGenre(genre)}
                        className="px-3 py-1.5 border"
                        style={{
                          backgroundColor: selected ? primary : '#262626',
                          borderColor: selected ? primary : '#404040',
                        }}>
                        <Text
                          style={{fontFamily: HOME_FONT.medium}}
                          className={`text-xs ${
                            selected ? 'text-black' : 'text-white'
                          }`}>
                          {t(
                            option.titleKey ||
                              option.title ||
                              option.name ||
                              genre,
                          )}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </View>
            ) : null}
            {filters.dubbed ? (
              <View className="flex-row items-center justify-between py-3 border-t border-white/10">
                <Text
                  style={{fontFamily: HOME_FONT.regular}}
                  className="text-white text-sm">
                  {t('Dubbed')}
                </Text>
                <Switch
                  value={!!draft.dubbed}
                  onValueChange={dubbed =>
                    setDraft(current => ({...current, dubbed}))
                  }
                  trackColor={{false: '#404040', true: primary}}
                  thumbColor="white"
                />
              </View>
            ) : null}
            {filters.random ? (
              <View className="flex-row items-center justify-between py-3 border-t border-white/10">
                <Text
                  style={{fontFamily: HOME_FONT.regular}}
                  className="text-white text-sm">
                  {t('Random')}
                </Text>
                <Switch
                  value={!!draft.random}
                  onValueChange={random =>
                    setDraft(current => ({...current, random}))
                  }
                  trackColor={{false: '#404040', true: primary}}
                  thumbColor="white"
                />
              </View>
            ) : null}
          </ScrollView>
          <View className="flex-row gap-3 mt-5">
            <TouchableOpacity
              onPress={() => setDraft(createEmptyArchiveFilterSelection())}
              className="flex-1 bg-[#262626] py-3 items-center">
              <Text
                style={{fontFamily: HOME_FONT.regular}}
                className="text-white font-semibold">
                {t('Reset')}
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => onApply({...draft, genres: [...draft.genres]})}
              className="flex-1 py-3 items-center"
              style={{backgroundColor: primary}}>
              <Text
                style={{fontFamily: HOME_FONT.regular}}
                className="text-black font-semibold">
                {t('Apply')}
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </VegaModal>
  );
};

export default ArchiveFilterModal;
