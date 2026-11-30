import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  AccessibilityInfo,
  AppState,
  BackHandler,
  findNodeHandle,
  Keyboard,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import {NavigationContext} from '@react-navigation/native';
import {Ionicons} from '@expo/vector-icons';
import {useTranslation} from 'react-i18next';
import useThemeStore from '../lib/zustand/themeStore';
import {HOME_FONT} from './homePresentation';
import {
  placeVegaMenu,
  type MenuInsets,
  type MenuRect,
} from './vegaMenuPlacement';

export type VegaMenuOption = {
  key: string;
  label: string;
  detail?: string;
  icon?: React.ComponentProps<typeof Ionicons>['name'];
  selected?: boolean;
  onPress: () => void;
  trailingAction?: {label: string; onPress: () => void};
};
type MenuRequest = {
  id: symbol;
  anchor: View;
  getAnchor: () => View | null;
  label: string;
  width: number;
  options: VegaMenuOption[];
};
type ActiveMenu = MenuRequest & {
  placement: NonNullable<ReturnType<typeof placeVegaMenu>>;
};
export type VegaMenuHandle = {dismiss: (restoreFocus?: boolean) => boolean};
const MIN_TARGET_HEIGHT = 48;
const MENU_PADDING = 6;
const LABEL_LINE_HEIGHT = 20;
const DETAIL_LINE_HEIGHT = 17;
const ROW_PADDING = 10;
const ROW_SPACING = 4;
const PRESS_RIPPLE = {color: '#ffffff18'};

const MenuContext = createContext<{
  activeId?: symbol;
  open: (request: MenuRequest) => void;
  dismiss: (id?: symbol, restoreFocus?: boolean) => boolean;
} | null>(null);

function measure(view: View, callback: (rect: MenuRect) => void) {
  view.measureInWindow((x, y, width, height) =>
    callback({x, y, width, height}),
  );
}

function focus(view: View | null) {
  const tag = findNodeHandle(view);
  if (tag != null) {
    AccessibilityInfo.setAccessibilityFocus(tag);
  }
}

export function VegaMenuHost({
  children,
  ref,
  top,
  bottom,
  nativeDialog = false,
}: MenuInsets & {
  children: React.ReactNode;
  ref?: React.Ref<VegaMenuHandle>;
  nativeDialog?: boolean;
}) {
  const {t} = useTranslation();
  const primary = useThemeStore(state => state.primary);
  const navigation = useContext(NavigationContext);
  const {width, height, fontScale} = useWindowDimensions();
  const viewport = useRef<View>(null);
  const pending = useRef<MenuRequest | null>(null);
  const backSubscription = useRef<ReturnType<
    typeof BackHandler.addEventListener
  > | null>(null);
  const [active, setActive] = useState<ActiveMenu | null>(null);

  const dismiss = useCallback((id?: symbol, restoreFocus = false) => {
    const previous = pending.current;
    if (!previous || (id && previous.id !== id)) {
      return false;
    }
    pending.current = null;
    backSubscription.current?.remove();
    backSubscription.current = null;
    setActive(null);
    if (restoreFocus) {
      requestAnimationFrame(() => {
        if (!pending.current) {
          focus(previous.getAnchor());
        }
      });
    }
    return true;
  }, []);
  useImperativeHandle(
    ref,
    () => ({
      dismiss: (restoreFocus = true) => dismiss(undefined, restoreFocus),
    }),
    [dismiss],
  );

  const open = useCallback(
    (request: MenuRequest) => {
      const host = viewport.current;
      if (!host || !request.options.length) {
        return;
      }
      dismiss();
      pending.current = request;
      if (!nativeDialog) {
        backSubscription.current = BackHandler.addEventListener(
          'hardwareBackPress',
          () => dismiss(request.id, true),
        );
      }
      measure(host, bounds => {
        if (pending.current !== request) {
          return;
        }
        measure(request.anchor, anchor => {
          if (pending.current !== request) {
            return;
          }
          const preferredHeight = Math.min(
            352,
            request.options.reduce(
              (sum, option) => {
                const detailHeight = option.detail
                  ? Math.ceil(2 * DETAIL_LINE_HEIGHT * fontScale) + 3
                  : 0;
                return sum + Math.max(
                  MIN_TARGET_HEIGHT,
                  Math.ceil(LABEL_LINE_HEIGHT * fontScale) + detailHeight + 2 * ROW_PADDING,
                );
              },
              2 * MENU_PADDING + 2 +
                (request.options.length - 1) * (2 * ROW_SPACING + StyleSheet.hairlineWidth),
            ),
          );
          const keyboard = Keyboard.metrics();
          const keyboardOverlap = keyboard
            ? bounds.y + bounds.height - keyboard.screenY
            : 0;
          const placement = placeVegaMenu(
            bounds,
            anchor,
            request.width,
            preferredHeight,
            {top, bottom: Math.max(bottom ?? 0, keyboardOverlap)},
          );
          if (placement) {
            setActive({...request, placement});
          } else {
            dismiss(request.id);
          }
        });
      });
    },
    [dismiss, fontScale, top, bottom, nativeDialog],
  );

  useEffect(() => {
    dismiss();
  }, [width, height, fontScale, top, bottom, dismiss]);
  useEffect(
    () => navigation?.addListener('blur', () => dismiss()),
    [navigation, dismiss],
  );
  useEffect(() => {
    const keyboardShow = Keyboard.addListener('keyboardDidShow', () =>
      dismiss(),
    );
    const keyboardHide = Keyboard.addListener('keyboardDidHide', () =>
      dismiss(),
    );
    const appState = AppState.addEventListener('change', state => {
      if (state !== 'active') {
        dismiss();
      }
    });
    return () => {
      keyboardShow.remove();
      keyboardHide.remove();
      appState.remove();
      pending.current = null;
      backSubscription.current?.remove();
      backSubscription.current = null;
    };
  }, [dismiss]);
  const context = useMemo(
    () => ({activeId: active?.id, open, dismiss}),
    [active?.id, open, dismiss],
  );
  let focusIndex = active?.options.findIndex(option => option.selected) ?? -1;
  focusIndex = Math.max(focusIndex, 0);
  const list = useRef<ScrollView>(null);
  const focusedOption = useRef<View>(null);
  return (
    <MenuContext.Provider value={context}>
      <View
        ref={viewport}
        collapsable={false}
        style={styles.host}
        onLayout={() => dismiss()}>
        <View
          style={styles.host}
          accessibilityElementsHidden={!!active}
          importantForAccessibility={active ? 'no-hide-descendants' : 'auto'}>
          {children}
        </View>
        {active && (
          <View style={styles.overlay} accessibilityViewIsModal>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('Close')}
              style={StyleSheet.absoluteFill}
              onPress={() => dismiss(active.id, true)}
            />
            <View
              testID="vega-menu-panel"
              accessibilityLabel={active.label}
              style={[styles.menu, active.placement]}>
              <ScrollView
                ref={list}
                style={styles.menuList}
                keyboardShouldPersistTaps="handled"
                contentContainerStyle={styles.menuContent}>
                {active.options.map((option, index) => (
                  <View
                    key={option.key}
                    style={[
                      styles.optionRow,
                      index < active.options.length - 1 && styles.optionDivider,
                    ]}
                    onLayout={
                      index === focusIndex
                        ? event => {
                            const {y, height: optionHeight} = event.nativeEvent.layout;
                            const viewportHeight = active.placement.maxHeight - 2;
                            const hiddenHeight = y + optionHeight + MENU_PADDING - viewportHeight;
                            if (option.selected && hiddenHeight > 0) {
                              list.current?.scrollTo({
                                y: Math.min(Math.max(0, y - MENU_PADDING), hiddenHeight),
                                animated: false,
                              });
                            }
                            requestAnimationFrame(() =>
                              focus(focusedOption.current),
                            );
                          }
                        : undefined
                    }>
                    <Pressable
                      ref={index === focusIndex ? focusedOption : undefined}
                      accessibilityRole={
                        option.selected === undefined ? 'menuitem' : 'radio'
                      }
                      accessibilityLabel={
                        option.detail ? `${option.label}, ${option.detail}` : option.label
                      }
                      accessibilityState={
                        option.selected === undefined
                          ? undefined
                          : {selected: option.selected}
                      }
                      // NativeWind's Pressable interop expects an inline style object or array.
                      style={styles.option}
                      android_ripple={PRESS_RIPPLE}
                      onPress={() => {
                        if (dismiss(active.id, true)) {
                          option.onPress();
                        }
                      }}>
                      {option.selected && (
                        <View
                          pointerEvents="none"
                          style={[
                            styles.selectionTint,
                            {backgroundColor: primary},
                          ]}
                        />
                      )}
                      {option.icon && (
                        <Ionicons
                          name={option.icon}
                          color="#c7c8ce"
                          size={21}
                        />
                      )}
                      <View style={styles.optionText}>
                        <Text style={styles.label}>{option.label}</Text>
                        {option.detail && (
                          <Text style={styles.detail} numberOfLines={2}>
                            {option.detail}
                          </Text>
                        )}
                      </View>
                      {option.selected && (
                        <Ionicons name="checkmark" color={primary} size={22} />
                      )}
                    </Pressable>
                    {option.trailingAction && (
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={option.trailingAction.label}
                        style={styles.trailingAction}
                        android_ripple={PRESS_RIPPLE}
                        onPress={() => {
                          if (dismiss(active.id)) {
                            option.trailingAction?.onPress();
                          }
                        }}>
                        <Ionicons
                          name="trash-outline"
                          color="#fb8b8b"
                          size={20}
                        />
                      </Pressable>
                    )}
                  </View>
                ))}
              </ScrollView>
            </View>
          </View>
        )}
      </View>
    </MenuContext.Provider>
  );
}

export function VegaMenuTrigger({
  label,
  value,
  options,
  icon,
  width = 264,
  disabled,
}: {
  label: string;
  value?: string;
  options: VegaMenuOption[];
  icon?: React.ComponentProps<typeof Ionicons>['name'];
  width?: number;
  disabled?: boolean;
}) {
  const context = useContext(MenuContext);
  const dismiss = context?.dismiss;
  const id = useRef(Symbol('vega-menu')).current;
  const anchor = useRef<View>(null);
  const primary = useThemeStore(state => state.primary);
  const expanded = context?.activeId === id;
  useEffect(
    () => () => {
      dismiss?.(id);
    },
    [dismiss, id],
  );
  useEffect(() => {
    if (disabled || !options.length) {
      dismiss?.(id);
    }
  }, [disabled, dismiss, id, options.length]);
  return (
    <Pressable
      ref={anchor}
      collapsable={false}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityValue={value === undefined ? undefined : {text: value}}
      accessibilityState={{
        expanded,
        disabled: !!disabled || options.length === 0,
      }}
      disabled={disabled || !options.length}
      style={[
        styles.trigger,
        icon && styles.iconTrigger,
        expanded && {borderColor: primary},
        (disabled || options.length === 0) && styles.disabledTrigger,
      ]}
      android_ripple={PRESS_RIPPLE}
      onPress={() => {
        if (anchor.current && !dismiss?.(id, true)) {
          context?.open({
            id,
            anchor: anchor.current,
            getAnchor: () => anchor.current,
            label,
            width,
            options,
          });
        }
      }}>
      {icon ? (
        <Ionicons
          name={icon}
          size={24}
          color={expanded ? primary : '#c7c8ce'}
        />
      ) : (
        <>
          <Text style={[styles.label, styles.optionText]}>{value}</Text>
          <Ionicons
            name={expanded ? 'chevron-up' : 'chevron-down'}
            size={18}
            color="#c7c8ce"
          />
        </>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  host: {flex: 1},
  overlay: {...StyleSheet.absoluteFillObject, zIndex: 100},
  menu: {
    position: 'absolute',
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#3b3d46',
    backgroundColor: '#23252b',
    elevation: 8,
    shadowColor: '#000',
    shadowOffset: {width: 0, height: 4},
    shadowOpacity: 0.3,
    shadowRadius: 8,
  },
  menuList: {flexShrink: 1},
  menuContent: {padding: MENU_PADDING, gap: ROW_SPACING},
  optionRow: {flexDirection: 'row', alignItems: 'center'},
  optionDivider: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#444650',
    paddingBottom: ROW_SPACING,
  },
  option: {
    flex: 1,
    minHeight: MIN_TARGET_HEIGHT,
    paddingHorizontal: 12,
    paddingVertical: ROW_PADDING,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderRadius: 6,
    overflow: 'hidden',
  },
  selectionTint: {...StyleSheet.absoluteFillObject, opacity: 0.12},
  optionText: {minWidth: 0, flex: 1},
  label: {
    color: 'white',
    fontFamily: HOME_FONT.medium,
    fontSize: 14,
    lineHeight: LABEL_LINE_HEIGHT,
  },
  detail: {
    marginTop: 3,
    color: '#b5b6bf',
    fontFamily: HOME_FONT.regular,
    fontSize: 12,
    lineHeight: DETAIL_LINE_HEIGHT,
  },
  trailingAction: {
    minWidth: MIN_TARGET_HEIGHT,
    minHeight: MIN_TARGET_HEIGHT,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 6,
    overflow: 'hidden',
  },
  trigger: {
    minHeight: MIN_TARGET_HEIGHT,
    paddingHorizontal: 10,
    paddingVertical: 6,
    gap: 8,
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 8,
    backgroundColor: '#292b33',
    borderColor: '#51545f',
    borderWidth: 1,
    overflow: 'hidden',
  },
  iconTrigger: {
    width: MIN_TARGET_HEIGHT,
    justifyContent: 'center',
  },
  disabledTrigger: {opacity: 0.6},
});
