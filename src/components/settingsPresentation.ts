import {StyleSheet} from 'react-native';
import {HOME_FONT} from './homePresentation';

export const settingsPresentation = StyleSheet.create({
  page: {flex: 1, backgroundColor: 'black'},
  body: {fontFamily: HOME_FONT.regular},
  medium: {fontFamily: HOME_FONT.medium},
  bold: {fontFamily: HOME_FONT.bold},
  title: {fontFamily: HOME_FONT.heading, fontSize: 22, color: 'white'},
  field: {
    minHeight: 48, color: 'white', fontFamily: HOME_FONT.regular,
    paddingVertical: 10, paddingHorizontal: 12, backgroundColor: '#202126',
    borderWidth: 1, borderColor: '#383a43', borderRadius: 6,
  },
  formButton: {
    minHeight: 48, paddingHorizontal: 12, paddingVertical: 8,
    borderRadius: 6, alignItems: 'center', justifyContent: 'center',
  },
});
