import {SafeAreaView} from 'react-native-safe-area-context';
import {settingsPresentation} from '../../components/settingsPresentation';
import {
  View,
  Text,
  Switch,
  ScrollView,
  TouchableOpacity,
  ToastAndroid,
} from 'react-native';
import React, {useState} from 'react';
import useAdaptiveNavigation from '../../lib/hooks/useAdaptiveNavigation';
import {settingsStorage} from '../../lib/storage';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import RNReactNativeHapticFeedback from 'react-native-haptic-feedback';
import useThemeStore from '../../lib/zustand/themeStore';
import Dropdown from '../../components/VegaDropdown';
import {DEFAULT_PRIMARY} from '../../lib/utils/themeColors';
import {themes} from '../../lib/constants';
import {TextInput} from 'react-native';
import Constants from 'expo-constants';
import useUiSettingsStore from '../../lib/zustand/uiSettingsStore';
import {useTranslation} from 'react-i18next';
import {setAppLanguage, SupportedLanguage} from '../../i18n';
import DownloadLocationPreference from './components/DownloadLocationPreference';
import DnsSettings from './components/DnsSettings';
import TmdbApiKeySettings from './components/TmdbApiKeySettings';
// Lazy-load Firebase to allow running without google-services.json
const getAnalytics = (): any | null => {
  try {
    return require('@react-native-firebase/analytics').default;
  } catch {
    return null;
  }
};
const getCrashlytics = (): any | null => {
  try {
    return require('@react-native-firebase/crashlytics').default;
  } catch {
    return null;
  }
};

const Preferences = () => {
  const hasFirebase = Boolean(Constants?.expoConfig?.extra?.hasFirebase);
  const {t} = useTranslation();
  const {isTabletDevice} = useAdaptiveNavigation();
  const {primary, setPrimary, isCustom, setCustom} = useThemeStore(
    state => state,
  );
  const showRecentlyWatched = useUiSettingsStore(
    state => state.showRecentlyWatched,
  );
  const setShowRecentlyWatched = useUiSettingsStore(
    state => state.setShowRecentlyWatched,
  );
  const tabletRotationEnabled = useUiSettingsStore(
    state => state.tabletRotationEnabled,
  );
  const setTabletRotationEnabled = useUiSettingsStore(
    state => state.setTabletRotationEnabled,
  );
  const showHamburgerMenu = useUiSettingsStore(
    state => state.showHamburgerMenu,
  );
  const setShowHamburgerMenu = useUiSettingsStore(
    state => state.setShowHamburgerMenu,
  );
  const disableDrawer = useUiSettingsStore(state => state.disableDrawer);
  const setDisableDrawer = useUiSettingsStore(state => state.setDisableDrawer);
  const [language, setLanguage] = useState<SupportedLanguage>(
    settingsStorage.getAppLanguage(),
  );
  const languageOptions = [
    {label: t('English'), value: 'en'},
    {label: t('Italian'), value: 'it'},
  ];
  const [ExcludedQualities, setExcludedQualities] = useState(
    settingsStorage.getExcludedQualities(),
  );

  const [customColor, setCustomColor] = useState(
    settingsStorage.getCustomColor(),
  );

  const [showMediaControls, setShowMediaControls] = useState<boolean>(
    settingsStorage.showMediaControls(),
  );

  const [hideSeekButtons, setHideSeekButtons] = useState<boolean>(
    settingsStorage.hideSeekButtons(),
  );

  const [enable2xGesture, setEnable2xGesture] = useState<boolean>(
    settingsStorage.isEnable2xGestureEnabled(),
  );

  const [enableSwipeGesture, setEnableSwipeGesture] = useState<boolean>(
    settingsStorage.isSwipeGestureEnabled(),
  );

  const [enableVideoSkip, setEnableVideoSkip] = useState<boolean>(
    settingsStorage.isVideoSkipEnabled(),
  );

  const [showFillerEpisodes, setShowFillerEpisodes] = useState<boolean>(
    settingsStorage.showFillerEpisodes(),
  );

  const showTabBarLables = useUiSettingsStore(state => state.showTabBarLabels);
  const setShowTabBarLables = useUiSettingsStore(
    state => state.setShowTabBarLabels,
  );

  const [OpenExternalPlayer, setOpenExternalPlayer] = useState(
    settingsStorage.getBool('useExternalPlayer', false),
  );
  const [castProvider, setCastProvider] = useState<'native' | 'wvc' | 'vega'>(
    settingsStorage.getCastProvider(),
  );
  const castProviderOptions = [
    {label: t('Native Cast (Recommended)'), value: 'native'},
    {label: t('Vega Cast (LAN/Web)'), value: 'vega'},
    {label: t('Web Video Caster'), value: 'wvc'},
  ];

  const [hapticFeedback, setHapticFeedback] = useState(
    settingsStorage.isHapticFeedbackEnabled(),
  );

  const [alwaysUseExternalDownload, setAlwaysUseExternalDownload] = useState(
    settingsStorage.getBool('alwaysExternalDownloader') || false,
  );

  const [telemetryOptIn, setTelemetryOptIn] = useState<boolean>(
    settingsStorage.isTelemetryOptIn(),
  );

  return (
    <SafeAreaView
      edges={['top', 'left', 'right']}
      style={settingsPresentation.page}>
      <ScrollView
        className="w-full h-full bg-black"
        contentContainerStyle={{
          paddingBottom: 24,
        }}>
        <View className="p-5">
          <Text
            style={settingsPresentation.title}
            className="text-2xl font-bold text-white mb-6">
            {t('Preferences')}
          </Text>

          {/* Language Section */}
          <View className="mb-6">
            <Text
              style={settingsPresentation.body}
              className="text-gray-400 text-sm mb-3">
              {t('Language')}
            </Text>
            <View className="bg-[#141519] rounded-none overflow-hidden">
              <View className="flex-row items-center px-4 justify-between p-4 border-b border-[#23252b]">
                <Text
                  style={settingsPresentation.body}
                  className="text-white text-base">
                  {t('App Language')}
                </Text>
                <View className="w-36">
                  <Dropdown
                    selectedTextStyle={{
                      color: 'white',
                      fontSize: 14,
                      fontWeight: '500',
                    }}
                    containerStyle={{
                      backgroundColor: '#262626',
                      borderRadius: 8,
                      borderWidth: 0,
                      marginTop: 4,
                    }}
                    itemTextStyle={{color: 'white'}}
                    activeColor="#3A3A3A"
                    itemContainerStyle={{
                      backgroundColor: '#262626',
                      borderWidth: 0,
                    }}
                    style={{
                      backgroundColor: '#262626',
                      borderWidth: 0,
                    }}
                    iconStyle={{tintColor: 'white'}}
                    placeholderStyle={{color: 'white'}}
                    labelField="label"
                    valueField="value"
                    data={languageOptions}
                    value={language}
                    onChange={item => {
                      const nextLanguage = item.value as SupportedLanguage;
                      setLanguage(nextLanguage);
                      setAppLanguage(nextLanguage);
                    }}
                  />
                </View>
              </View>
            </View>
          </View>

          <DnsSettings primary={primary} />

          <TmdbApiKeySettings primary={primary} />

          {/* Theme Section */}
          <View className="mb-6">
            <Text
              style={settingsPresentation.body}
              className="text-gray-400 text-sm mb-3">
              {t('Appearance')}
            </Text>
            <View className="bg-[#141519] rounded-none overflow-hidden">
              {/* Theme Selector */}
              <View className="flex-row items-center px-4 justify-between p-4 border-b border-[#23252b]">
                <Text
                  style={settingsPresentation.body}
                  className="text-white text-base">
                  {t('Theme')}
                </Text>
                <View className="w-36">
                  {isCustom ? (
                    <View className="flex-row items-center gap-2">
                      <TextInput
                        style={{
                          color: 'white',
                          backgroundColor: '#262626',
                          borderRadius: 8,
                          paddingHorizontal: 8,
                          paddingVertical: 4,
                          fontSize: 14,
                        }}
                        placeholder={t('Hex Color')}
                        placeholderTextColor="gray"
                        value={customColor}
                        onChangeText={setCustomColor}
                        onSubmitEditing={e => {
                          if (e.nativeEvent.text.length < 7) {
                            ToastAndroid.show(
                              t('Invalid Color'),
                              ToastAndroid.SHORT,
                            );
                            return;
                          }
                          settingsStorage.setCustomColor(e.nativeEvent.text);
                          setPrimary(e.nativeEvent.text);
                        }}
                      />
                      <TouchableOpacity
                        onPress={() => {
                          setCustom(false);
                          setPrimary(DEFAULT_PRIMARY);
                        }}>
                        <MaterialCommunityIcons
                          name="close"
                          size={20}
                          color="gray"
                        />
                      </TouchableOpacity>
                    </View>
                  ) : (
                    <Dropdown
                      selectedTextStyle={{
                        color: 'white',
                        fontSize: 14,
                        fontWeight: '500',
                      }}
                      containerStyle={{
                        backgroundColor: '#262626',
                        borderRadius: 8,
                        borderWidth: 0,
                        marginTop: 4,
                      }}
                      itemTextStyle={{color: 'white'}}
                      activeColor="#3A3A3A"
                      itemContainerStyle={{
                        backgroundColor: '#262626',
                        borderWidth: 0,
                      }}
                      style={{
                        backgroundColor: '#262626',
                        borderWidth: 0,
                      }}
                      iconStyle={{tintColor: 'white'}}
                      placeholderStyle={{color: 'white'}}
                      labelField="label"
                      valueField="color"
                      data={themes.map(theme => ({
                        ...theme,
                        label:
                          theme.name === 'Custom' ? t('Custom') : theme.name,
                      }))}
                      value={primary}
                      onChange={value => {
                        if (value.name === 'Custom') {
                          setCustom(true);
                          setPrimary(customColor);
                          return;
                        }
                        setPrimary(value.color);
                      }}
                    />
                  )}
                </View>
              </View>

              {/* Haptic Feedback */}
              <View className="flex-row items-center justify-between p-4 border-b border-[#23252b]">
                <Text
                  style={settingsPresentation.body}
                  className="text-white text-base">
                  {t('Haptic Feedback')}
                </Text>
                <Switch
                  thumbColor={hapticFeedback ? primary : 'gray'}
                  value={hapticFeedback}
                  onValueChange={() => {
                    settingsStorage.setHapticFeedbackEnabled(!hapticFeedback);
                    setHapticFeedback(!hapticFeedback);
                  }}
                />
              </View>

              {/* Analytics & Crashlytics Opt-In */}
              <View className="flex-row items-center justify-between p-4 border-b border-[#23252b]">
                <Text
                  style={settingsPresentation.body}
                  className="text-white text-base">
                  {t('Usage & Crash Reports')}
                </Text>
                <Switch
                  thumbColor={telemetryOptIn ? primary : 'gray'}
                  value={telemetryOptIn}
                  onValueChange={async () => {
                    const next = !telemetryOptIn;
                    setTelemetryOptIn(next);
                    settingsStorage.setTelemetryOptIn(next);
                    if (hasFirebase) {
                      try {
                        const crashlytics = getCrashlytics();
                        crashlytics &&
                          (await crashlytics().setCrashlyticsCollectionEnabled(
                            next,
                          ));
                      } catch {}
                      try {
                        const analytics = getAnalytics();
                        analytics &&
                          (await analytics().setAnalyticsCollectionEnabled(
                            next,
                          ));
                        // Also update consent for completeness
                        analytics &&
                          (await analytics().setConsent({
                            analytics_storage: next,
                            ad_storage: next,
                            ad_user_data: next,
                            ad_personalization: next,
                          }));
                      } catch {}
                    }
                  }}
                />
              </View>

              {/* Show Tab Bar Labels */}
              <View className="flex-row items-center justify-between p-4 border-b border-[#23252b]">
                <Text
                  style={settingsPresentation.body}
                  className="text-white text-base">
                  {t('Show Tab Bar Labels')}
                </Text>
                <Switch
                  thumbColor={showTabBarLables ? primary : 'gray'}
                  value={showTabBarLables}
                  onValueChange={() => {
                    setShowTabBarLables(!showTabBarLables);
                  }}
                />
              </View>

              {/* Show Hamburger Menu */}
              <View className="flex-row items-center justify-between p-4 border-b border-[#23252b]">
                <Text
                  style={settingsPresentation.body}
                  className="text-white text-base">
                  {t('Show Hamburger Menu')}
                </Text>
                <Switch
                  thumbColor={showHamburgerMenu ? primary : 'gray'}
                  value={showHamburgerMenu}
                  onValueChange={() => {
                    setShowHamburgerMenu(!showHamburgerMenu);
                  }}
                />
              </View>

              {/* Show Recently Watched */}
              <View className="flex-row items-center justify-between p-4 border-b border-[#23252b]">
                <Text
                  style={settingsPresentation.body}
                  className="text-white text-base">
                  {t('Show Recently Watched')}
                </Text>
                <Switch
                  thumbColor={showRecentlyWatched ? primary : 'gray'}
                  value={showRecentlyWatched}
                  onValueChange={() => {
                    setShowRecentlyWatched(!showRecentlyWatched);
                  }}
                />
              </View>

              {/* Disable Drawer */}
              <View className="flex-row items-center justify-between p-4 border-b border-[#23252b]">
                <Text
                  style={settingsPresentation.body}
                  className="text-white text-base">
                  {t('Disable Drawer')}
                </Text>
                <Switch
                  thumbColor={disableDrawer ? primary : 'gray'}
                  value={disableDrawer}
                  onValueChange={() => {
                    setDisableDrawer(!disableDrawer);
                  }}
                />
              </View>

              {/* Tablet Rotation */}
              {isTabletDevice && (
                <View className="flex-row items-center justify-between p-4 border-b border-[#23252b]">
                  <Text
                    style={settingsPresentation.body}
                    className="text-white text-base flex-1">
                    {t('Allow Screen Rotation on Tablet')}
                  </Text>
                  <Switch
                    thumbColor={tabletRotationEnabled ? primary : 'gray'}
                    value={tabletRotationEnabled}
                    onValueChange={() => {
                      setTabletRotationEnabled(!tabletRotationEnabled);
                    }}
                  />
                </View>
              )}

              <DownloadLocationPreference primary={primary} />

              {/* Always Use External Downloader */}
              <View className="flex-row items-center justify-between p-4">
                <Text
                  style={settingsPresentation.body}
                  className="text-white text-base flex-1">
                  {t('Always Use External Downloader')}
                </Text>
                <Switch
                  thumbColor={alwaysUseExternalDownload ? primary : 'gray'}
                  value={alwaysUseExternalDownload}
                  onValueChange={() => {
                    settingsStorage.setBool(
                      'alwaysExternalDownloader',
                      !alwaysUseExternalDownload,
                    );
                    setAlwaysUseExternalDownload(!alwaysUseExternalDownload);
                  }}
                />
              </View>
            </View>
          </View>

          {/* Player Settings */}
          <View className="mb-6">
            <Text
              style={settingsPresentation.body}
              className="text-gray-400 text-sm mb-3">
              {t('Player')}
            </Text>
            <View className="bg-[#141519] rounded-none overflow-hidden">
              {/* Cast Provider */}
              <View className="flex-row items-center justify-between p-4 border-b border-[#23252b]">
                <Text
                  style={settingsPresentation.body}
                  className="text-white text-base">
                  {t('Cast Provider')}
                </Text>
                <View className="w-44">
                  <Dropdown
                    selectedTextStyle={{
                      color: 'white',
                      fontSize: 14,
                      fontWeight: '500',
                      textAlign: 'right',
                    }}
                    containerStyle={{
                      backgroundColor: '#262626',
                      borderRadius: 8,
                      borderWidth: 0,
                      marginTop: 4,
                    }}
                    itemTextStyle={{color: 'white'}}
                    activeColor="#3A3A3A"
                    itemContainerStyle={{
                      backgroundColor: '#262626',
                      borderWidth: 0,
                    }}
                    style={{
                      backgroundColor: '#262626',
                      borderWidth: 0,
                      borderRadius: 8,
                      paddingHorizontal: 10,
                      paddingVertical: 6,
                    }}
                    iconStyle={{tintColor: 'white'}}
                    placeholderStyle={{color: 'white'}}
                    labelField="label"
                    valueField="value"
                    data={castProviderOptions}
                    value={castProvider}
                    onChange={item => {
                      const nextProvider = item.value as
                        | 'native'
                        | 'wvc'
                        | 'vega';
                      setCastProvider(nextProvider);
                      settingsStorage.setCastProvider(nextProvider);
                    }}
                  />
                </View>
              </View>

              {/* External Player */}
              <View className="flex-row items-center justify-between p-4 border-b border-[#23252b]">
                <Text
                  style={settingsPresentation.body}
                  className="text-white text-base flex-1">
                  {t('Always Use External Player')}
                </Text>
                <Switch
                  thumbColor={OpenExternalPlayer ? primary : 'gray'}
                  value={OpenExternalPlayer}
                  onValueChange={val => {
                    settingsStorage.setBool('useExternalPlayer', val);
                    setOpenExternalPlayer(val);
                  }}
                />
              </View>

              {/* Video skip database */}
              <View className="flex-row items-center justify-between p-4 border-b border-[#23252b]">
                <View className="flex-1 pr-4">
                  <Text
                    style={settingsPresentation.body}
                    className="text-white text-base">
                    {t('Skip timestamps')}
                  </Text>
                  <Text
                    style={settingsPresentation.body}
                    className="text-white/50 text-xs mt-1">
                    {t('Show skip buttons from supported databases.')}
                  </Text>
                </View>
                <Switch
                  thumbColor={enableVideoSkip ? primary : 'gray'}
                  value={enableVideoSkip}
                  onValueChange={value => {
                    settingsStorage.setVideoSkipEnabled(value);
                    setEnableVideoSkip(value);
                  }}
                />
              </View>

              <View className="flex-row items-center justify-between p-4 border-b border-[#23252b]">
                <View className="flex-1 pr-4">
                  <Text
                    style={settingsPresentation.body}
                    className="text-white text-base">
                    {t('Filler episodes')}
                  </Text>
                  <Text
                    style={settingsPresentation.body}
                    className="text-white/50 text-xs mt-1">
                    {t('Mark filler episodes in anime episode lists.')}
                  </Text>
                </View>
                <Switch
                  thumbColor={showFillerEpisodes ? primary : 'gray'}
                  value={showFillerEpisodes}
                  onValueChange={value => {
                    settingsStorage.setShowFillerEpisodes(value);
                    setShowFillerEpisodes(value);
                  }}
                />
              </View>

              {/* Media Controls */}
              <View className="flex-row items-center justify-between p-4 border-b border-[#23252b]">
                <Text
                  style={settingsPresentation.body}
                  className="text-white text-base">
                  {t('Media Controls')}
                </Text>
                <Switch
                  thumbColor={showMediaControls ? primary : 'gray'}
                  value={showMediaControls}
                  onValueChange={() => {
                    settingsStorage.setShowMediaControls(!showMediaControls);
                    setShowMediaControls(!showMediaControls);
                  }}
                />
              </View>

              {/* Hide Seek Buttons */}
              <View className="flex-row items-center justify-between p-4 border-b border-[#23252b]">
                <Text
                  style={settingsPresentation.body}
                  className="text-white text-base">
                  {t('Hide Seek Buttons')}
                </Text>
                <Switch
                  thumbColor={hideSeekButtons ? primary : 'gray'}
                  value={hideSeekButtons}
                  onValueChange={() => {
                    settingsStorage.setHideSeekButtons(!hideSeekButtons);
                    setHideSeekButtons(!hideSeekButtons);
                  }}
                />
              </View>

              {/* Swipe Gestures */}
              <View className="flex-row items-center justify-between p-4 border-b border-[#23252b]">
                <Text
                  style={settingsPresentation.body}
                  className="text-white text-base">
                  {t('Enable Swipe Gestures')}
                </Text>
                <Switch
                  thumbColor={enableSwipeGesture ? primary : 'gray'}
                  value={enableSwipeGesture}
                  onValueChange={() => {
                    settingsStorage.setSwipeGestureEnabled(!enableSwipeGesture);
                    setEnableSwipeGesture(!enableSwipeGesture);
                  }}
                />
              </View>

              {/* 2x Gesture */}
              <View className="flex-row items-center justify-between p-4">
                <Text
                  style={settingsPresentation.body}
                  className="text-white text-base">
                  {t('Enable 2x Gesture')}
                </Text>
                <Switch
                  thumbColor={enable2xGesture ? primary : 'gray'}
                  value={enable2xGesture}
                  onValueChange={() => {
                    const next = !enable2xGesture;
                    settingsStorage.setEnable2xGesture(next);
                    setEnable2xGesture(next);
                  }}
                />
              </View>
            </View>
          </View>

          {/* Quality Settings */}
          <View className="mb-6">
            <Text
              style={settingsPresentation.body}
              className="text-gray-400 text-sm mb-3">
              {t('Quality')}
            </Text>
            <View className="bg-[#141519] rounded-none p-4">
              <Text
                style={settingsPresentation.body}
                className="text-white text-base mb-3">
                {t('Excluded Qualities')}
              </Text>
              <View className="flex-row flex-wrap gap-2">
                {['360p', '480p', '720p'].map((quality, index) => (
                  <TouchableOpacity
                    key={index}
                    onPress={() => {
                      if (settingsStorage.isHapticFeedbackEnabled()) {
                        RNReactNativeHapticFeedback.trigger('effectTick');
                      }
                      const newExcluded = ExcludedQualities.includes(quality)
                        ? ExcludedQualities.filter(q => q !== quality)
                        : [...ExcludedQualities, quality];
                      setExcludedQualities(newExcluded);
                      settingsStorage.setExcludedQualities(newExcluded);
                    }}
                    style={{
                      backgroundColor: ExcludedQualities.includes(quality)
                        ? primary
                        : '#262626',
                    }}
                    className="px-4 py-2 rounded-lg">
                    <Text
                      style={settingsPresentation.body}
                      className="text-white text-sm">
                      {quality}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
            </View>
          </View>

          <View className="h-16" />
        </View>
      </ScrollView>
    </SafeAreaView>
  );
};

export default Preferences;
