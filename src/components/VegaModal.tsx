import React, {useCallback, useRef} from 'react';
import {findNodeHandle, Modal, NativeModules, Platform, type ModalProps, type View} from 'react-native';

// React Native forwards Modal's runtime ref to the native dialog host.
const ModalWithHostRef = Modal as React.ComponentType<ModalProps & React.RefAttributes<View>>;
const androidBars = Platform.OS === 'android' ? NativeModules.VegaModalSystemBars : undefined;

export default function VegaModal({onShow, ...props}: ModalProps) {
  const host = useRef<View | null>(null);
  const syncBars = useCallback(() => {
    const tag = findNodeHandle(host.current);
    if (tag != null) {
      androidBars?.applyToModal(tag);
    }
  }, []);
  const setHost = useCallback((view: View | null) => {
    host.current = view;
    if (view) {
      syncBars();
    }
  }, [syncBars]);

  if (!androidBars) {
    return <Modal {...props} onShow={onShow} />;
  }

  return (
    <ModalWithHostRef
      {...props}
      ref={setHost}
      statusBarTranslucent
      navigationBarTranslucent
      onShow={event => {
        syncBars();
        onShow?.(event);
      }}
    />
  );
}
