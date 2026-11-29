import React from 'react';
import {useTranslation} from 'react-i18next';
import {VegaMenuTrigger, type VegaMenuOption} from './VegaMenu';

export default function VegaDropdown<
  T extends {label: string; value?: string},
>({
  label,
  data,
  value,
  placeholder,
  getValue,
  getDetail,
  getTrailingAction,
  disabled,
  onChange,
}: {
  label: string;
  data: readonly T[];
  value?: string;
  placeholder?: string;
  getValue?: (item: T) => string;
  getDetail?: (item: T) => string;
  getTrailingAction?: (item: T) => VegaMenuOption['trailingAction'];
  disabled?: boolean;
  onChange: (item: T) => void;
}) {
  const {t} = useTranslation();
  const keyOf = (item: T) => getValue?.(item) ?? item.value ?? item.label;
  const selected = data.find(item => keyOf(item) === value);
  return (
    <VegaMenuTrigger
      label={label}
      value={selected?.label ?? placeholder ?? t('Select')}
      disabled={disabled}
      options={data.map(item => {
        const key = keyOf(item);
        return {
          key,
          label: item.label,
          detail: getDetail?.(item),
          trailingAction: getTrailingAction?.(item),
          selected: key === value,
          onPress: () => onChange(item),
        };
      })}
    />
  );
}
