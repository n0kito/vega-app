import VegaModal from '../../../components/VegaModal';
import {settingsPresentation} from '../../../components/settingsPresentation';
import React, {useEffect, useMemo, useState} from 'react';
import {
  ActivityIndicator,
  Alert,
  Keyboard,
  KeyboardAvoidingView,
  Linking,
  Platform,
  ScrollView,
  Text,
  TextInput,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from 'react-native';
import {MaterialCommunityIcons} from '@expo/vector-icons';
import Dropdown from '../../../components/VegaDropdown';
import {useTranslation} from 'react-i18next';
import {
  extensionStorage,
  ProviderSource,
} from '../../../lib/storage/extensionStorage';
import {extensionManager} from '../../../lib/services/ExtensionManager';
import {createProviderSource} from '../../../lib/utils/helpers';

type Props = {
  primary: string;
  visible: boolean;
  onSourceChanged: (
    source: ProviderSource | undefined,
    options?: {skipRefresh?: boolean},
  ) => void | Promise<void>;
};

type SourceDropdownItem = {
  label: string;
  value: string;
  url: string;
};

const PROVIDER_SOURCE_GUIDE_URL =
  'https://vega.8man.in/guide/adding-providers/';

const ProviderSourceManager = ({primary, visible, onSourceChanged}: Props) => {
  const {t} = useTranslation();
  const [sources, setSources] = useState<ProviderSource[]>([]);
  const [showAddDialog, setShowAddDialog] = useState(false);
  const [inputValue, setInputValue] = useState('');
  const [keyboardHeight, setKeyboardHeight] = useState(0);
  const [dialogHeight, setDialogHeight] = useState(0);
  const [isValidatingSource, setIsValidatingSource] = useState(false);
  const {height: windowHeight} = useWindowDimensions();

  const defaultSource = useMemo(() => {
    return sources.find(item => item.isDefault) || sources[0];
  }, [sources]);

  const keyboardVisible = keyboardHeight > 0;
  const dialogTopPadding = useMemo(() => {
    if (!keyboardVisible || dialogHeight <= 0) {
      return 24;
    }

    const availableHeight = Math.max(0, windowHeight - keyboardHeight);
    return Math.max(24, Math.floor((availableHeight - dialogHeight) / 2));
  }, [dialogHeight, keyboardHeight, keyboardVisible, windowHeight]);

  const handleDialogLayout = (height: number) => {
    setDialogHeight(previousHeight => {
      return Math.abs(previousHeight - height) > 1 ? height : previousHeight;
    });
  };

  const dropdownData: SourceDropdownItem[] = useMemo(
    () =>
      sources.map(source => ({
        label: source.author,
        value: source.author,
        url: source.url,
      })),
    [sources],
  );

  const reloadSources = () => {
    setSources(extensionStorage.getProviderSources());
  };

  useEffect(() => {
    if (!visible) {
      return;
    }

    const currentSources = extensionStorage.getProviderSources();
    setSources(currentSources);

    if (currentSources.length === 0) {
      setShowAddDialog(true);
    }
  }, [visible]);

  useEffect(() => {
    if (!showAddDialog) {
      setKeyboardHeight(0);
      return;
    }

    const showSubscription = Keyboard.addListener('keyboardDidShow', event => {
      setKeyboardHeight(event.endCoordinates.height);
    });
    const hideSubscription = Keyboard.addListener('keyboardDidHide', () => {
      setKeyboardHeight(0);
    });

    return () => {
      showSubscription.remove();
      hideSubscription.remove();
    };
  }, [showAddDialog]);

  const dismissDialog = () => {
    setShowAddDialog(false);
    setInputValue('');
  };

  const closeDialog = () => {
    if (isValidatingSource) {
      return;
    }
    dismissDialog();
  };

  const handleSelectSource = async (source: ProviderSource) => {
    extensionStorage.setDefaultProviderSource(source.author);
    reloadSources();
    await onSourceChanged(extensionStorage.getProviderSource());
  };

  const handleConfirmAdd = async () => {
    if (isValidatingSource) {
      return;
    }

    setIsValidatingSource(true);
    try {
      const parsedSource = createProviderSource(inputValue);
      const providers = await extensionManager.fetchManifest(
        parsedSource,
        true,
      );

      if (providers.length === 0) {
        throw new Error('Provider source manifest is empty');
      }

      extensionStorage.addProviderSources(
        parsedSource.author,
        parsedSource.url,
      );
      extensionStorage.setDefaultProviderSource(parsedSource.author);
      dismissDialog();
      reloadSources();
      await onSourceChanged(extensionStorage.getProviderSource(), {
        skipRefresh: true,
      });
    } catch (error) {
      Alert.alert(
        t('Invalid source'),
        t('Provider source could not be loaded. Check the URL and try again.'),
      );
    } finally {
      setIsValidatingSource(false);
    }
  };

  const handleRemoveSource = (author: string) => {
    if (sources.length <= 1) {
      Alert.alert(t('Cannot remove'), t('At least one source must remain.'));
      return;
    }

    Alert.alert(
      t('Remove source'),
      t('Remove {{source}} from provider sources?', {source: author}),
      [
        {text: t('Cancel'), style: 'cancel'},
        {
          text: t('Remove'),
          style: 'destructive',
          onPress: async () => {
            const installedForSource = extensionStorage
              .getInstalledProviders()
              .filter(provider => provider.source?.author === author);

            installedForSource.forEach(provider => {
              extensionStorage.uninstallProvider(provider.value, author);
            });

            extensionStorage.removeProviderSource(author);
            reloadSources();
            await onSourceChanged(extensionStorage.getProviderSource());
          },
        },
      ],
    );
  };

  if (!visible) {
    return null;
  }

  return (
    <View className="mx-4 mt-4">
      <View className="flex-row items-center gap-2">
        <View className="flex-1 bg-tertiary rounded-none px-3 py-2 border border-quaternary">
          <View className="flex-row items-center mb-1">
            <Text
              style={settingsPresentation.body}
              className="text-gray-400 text-xs">
              {t('Provider Source')}
            </Text>
            {defaultSource && (
              <MaterialCommunityIcons
                name="check-circle"
                size={14}
                color={primary}
                style={{marginLeft: 6}}
              />
            )}
          </View>

          <Dropdown
            label={t('Provider Source')}
            placeholder={t('Select a provider source')}
            data={dropdownData}
            value={defaultSource?.author}
            getDetail={item => item.url}
            getTrailingAction={item => item.value === defaultSource?.author ? undefined : {
              label: `${t('Remove source')} ${item.label}`,
              onPress: () => handleRemoveSource(item.value),
            }}
            onChange={item => {
              const selected = sources.find(source => source.author === item.value);
              if (selected) {
                handleSelectSource(selected);
              }
            }}
          />
        </View>

        <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel={t('Add Source')}
          className="w-12 h-12 rounded-md items-center justify-center"
          style={{backgroundColor: primary}}
          onPress={() => setShowAddDialog(true)}>
          <MaterialCommunityIcons name="plus" size={24} color="white" />
        </TouchableOpacity>
      </View>

      <VegaModal
        visible={showAddDialog}
        transparent
        animationType="fade"
        statusBarTranslucent
        onRequestClose={closeDialog}>
        <KeyboardAvoidingView
          className="flex-1"
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <ScrollView
            className="flex-1 bg-black/70"
            contentContainerStyle={{
              flexGrow: 1,
              justifyContent: keyboardVisible ? 'flex-start' : 'center',
              paddingHorizontal: 24,
              paddingTop: dialogTopPadding,
              paddingBottom: keyboardVisible ? keyboardHeight + 24 : 24,
            }}
            keyboardShouldPersistTaps="handled">
            <View
              className="w-full bg-tertiary rounded-2xl p-4 border border-quaternary"
              style={{maxHeight: '92%'}}
              onLayout={event =>
                handleDialogLayout(event.nativeEvent.layout.height)
              }>
              <View className="flex-row items-center justify-between mb-3">
                <Text
                  style={settingsPresentation.bold}
                  className="text-white text-base font-semibold flex-1"
                  numberOfLines={1}>
                  {t('Add Source')}
                </Text>
                <TouchableOpacity accessibilityRole="button" accessibilityLabel={t('Close')}
                  disabled={isValidatingSource} onPress={closeDialog}>
                  <MaterialCommunityIcons
                    name="close"
                    size={22}
                    color={isValidatingSource ? '#4B5563' : '#9CA3AF'}
                  />
                </TouchableOpacity>
              </View>
              <Text
                style={settingsPresentation.medium}
                className="text-white text-sm font-medium">
                {t('Enter source name or url to add provider')}
              </Text>
              <Text
                style={settingsPresentation.body}
                className="text-gray-400 text-sm leading-5 mt-2">
                {t('How to get source url check instructions')}{' '}
                <Text
                  style={settingsPresentation.body}
                  className="text-blue-400 text-sm leading-5"
                  onPress={() => Linking.openURL(PROVIDER_SOURCE_GUIDE_URL)}>
                  {t('here')}
                </Text>
              </Text>
              <TextInput
                accessibilityLabel={t('Enter source name or url to add provider')}
                className="mt-3"
                style={settingsPresentation.field}
                editable={!isValidatingSource}
                value={inputValue}
                onChangeText={setInputValue}
                autoCapitalize="none"
                autoCorrect={false}
                returnKeyType="done"
              />
              <View className="flex-row gap-2 mt-3">
                <TouchableOpacity
                  className="flex-1 bg-[#23252b]"
                  accessibilityRole="button"
                  disabled={isValidatingSource}
                  style={[settingsPresentation.formButton, {opacity: isValidatingSource ? 0.6 : 1}]}
                  onPress={closeDialog}>
                  <Text
                    style={settingsPresentation.medium}
                    className="text-white font-medium">
                    {t('Cancel')}
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  className="flex-1"
                  accessibilityRole="button"
                  disabled={isValidatingSource}
                  style={[settingsPresentation.formButton, {
                    backgroundColor: primary,
                    opacity: isValidatingSource ? 0.7 : 1,
                  }]}
                  onPress={handleConfirmAdd}>
                  {isValidatingSource ? (
                    <ActivityIndicator size="small" color="white" />
                  ) : (
                    <Text
                      style={settingsPresentation.medium}
                      className="text-white font-medium">
                      {t('Confirm')}
                    </Text>
                  )}
                </TouchableOpacity>
              </View>
            </View>
          </ScrollView>
        </KeyboardAvoidingView>
      </VegaModal>
    </View>
  );
};

export default ProviderSourceManager;
