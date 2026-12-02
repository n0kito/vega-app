import Ionicons from '@expo/vector-icons/Ionicons';
import React, {memo, useEffect, useMemo, useState} from 'react';
import {Image, Text, View} from 'react-native';
import {HOME_FONT} from './homePresentation';
import {useProviderArtworkRecovery} from '../lib/hooks/useProviderArtworkRecovery';

interface EpisodeMetadataProps {
  title: string;
  label?: string;
  fillerLabel?: string;
  audioLabel?: string;
  synopsis?: string;
  thumbnail?: string;
  fallbackThumbnail?: string;
  reserveThumbnail?: boolean;
  accentColor: string;
  thumbnailRecovery?: {link: string; seasonNumber: number; episodeNumber: number};
}

const normalizeOptionalText = (value?: string) => {
  const normalized = value?.trim();
  return normalized || undefined;
};

const EpisodeMetadata = ({
  title,
  label,
  fillerLabel,
  audioLabel,
  synopsis,
  thumbnail,
  fallbackThumbnail,
  reserveThumbnail = false,
  accentColor,
  thumbnailRecovery,
}: EpisodeMetadataProps): React.JSX.Element => {
  const [failedThumbnails, setFailedThumbnails] = useState<string[]>([]);
  const normalizedThumbnail = useMemo(
    () => normalizeOptionalText(thumbnail),
    [thumbnail],
  );
  const normalizedSynopsis = useMemo(
    () => normalizeOptionalText(synopsis),
    [synopsis],
  );
  const normalizedLabel = useMemo(() => normalizeOptionalText(label), [label]);
  const normalizedFillerLabel = useMemo(
    () => normalizeOptionalText(fillerLabel),
    [fillerLabel],
  );

  useEffect(() => {
    setFailedThumbnails([]);
  }, [normalizedThumbnail, fallbackThumbnail]);

  const providerThumbnail = useProviderArtworkRecovery({
    enabled: !!thumbnailRecovery,
    link: thumbnailRecovery?.link,
    seasonNumber: thumbnailRecovery?.seasonNumber,
    episodeNumber: thumbnailRecovery?.episodeNumber,
    field: 'thumbnail',
    candidates: [normalizedThumbnail],
    fallback: [normalizeOptionalText(fallbackThumbnail)],
  });
  const existingThumbnail = [normalizedThumbnail, normalizeOptionalText(fallbackThumbnail)]
    .find(uri => uri && !failedThumbnails.includes(uri));
  const displayedThumbnail = thumbnailRecovery ? providerThumbnail.uri : existingThumbnail;
  const showThumbnail = !!displayedThumbnail;

  return (
    <>
      {showThumbnail || reserveThumbnail ? (
        <View style={{position: 'relative', width: '44%', maxWidth: 160, aspectRatio: 16 / 9, overflow: 'hidden', alignSelf: 'flex-start', backgroundColor: '#23252b'}}>
          {showThumbnail && <Image
            source={{uri: displayedThumbnail}}
            className="h-full w-full"
            resizeMode="cover"
            onError={thumbnailRecovery ? providerThumbnail.onError : () => {
              if (displayedThumbnail) {setFailedThumbnails(previous => [...previous, displayedThumbnail]);}
            }}
          />}
          <View style={{position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.25)'}}>
            <Ionicons name="play-circle" size={30} color={accentColor} />
          </View>
        </View>
      ) : (
        <View className="w-8 items-center justify-center">
          <Ionicons name="play-circle" size={28} color={accentColor} />
        </View>
      )}

      <View style={{flex: 1, minWidth: 0}}>
        {normalizedLabel || normalizedFillerLabel || audioLabel ? (
          <View style={{flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginBottom: 4}}>
            {normalizedFillerLabel ? (
              <View className="h-6 justify-center rounded-full bg-white px-2.5">
                <Text className="text-xs font-semibold text-black">
                  {normalizedFillerLabel}
                </Text>
              </View>
            ) : null}
            {audioLabel ? (
              <View className="h-6 justify-center rounded-full bg-white/10 px-2.5">
                <Text className="text-xs font-semibold text-white">{audioLabel}</Text>
              </View>
            ) : null}
            {normalizedLabel ? (
              <Text
                style={{flexShrink: 1, color: '#a0a0a8', fontFamily: HOME_FONT.regular, fontSize: 12, lineHeight: 18}}
                numberOfLines={1}>
                {normalizedLabel}
              </Text>
            ) : null}
          </View>
        ) : null}
        <Text style={{color: 'white', fontFamily: HOME_FONT.medium, fontSize: 14, lineHeight: 20}} numberOfLines={3}>
          {title}
        </Text>
        {normalizedSynopsis ? (
          <Text style={{marginTop: 4, color: '#a0a0a8', fontFamily: HOME_FONT.regular, fontSize: 12, lineHeight: 17}} numberOfLines={2}>
            {normalizedSynopsis}
          </Text>
        ) : null}
      </View>
    </>
  );
};

export default memo(EpisodeMetadata);
