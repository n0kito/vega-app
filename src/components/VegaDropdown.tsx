import React from 'react';
import {Dropdown} from 'react-native-element-dropdown';
import type {DropdownProps} from 'react-native-element-dropdown/lib/typescript/components/Dropdown/model';
import VegaModal from './VegaModal';

export default function VegaDropdown<T>(props: DropdownProps<T>) {
  return <Dropdown {...props} modalComponent={VegaModal} />;
}
