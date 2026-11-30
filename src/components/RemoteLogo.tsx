import React, {useEffect, useRef, useState} from 'react';
import {Image, type ImageStyle, type StyleProp} from 'react-native';
import {fetchText, parse, SvgAst, type JsxAST} from 'react-native-svg';
import {inlineStyles} from 'react-native-svg/css';
import {isSvgArtworkUri} from '../lib/services/artworkSelection';

type RemoteLogoProps = {
  align?: 'left' | 'center';
  uri: string;
  width: number;
  height: number;
  onError: () => void;
  onLoad?: () => void;
  style?: StyleProp<ImageStyle>;
};

export default function RemoteLogo({
  align = 'center',
  uri,
  width,
  height,
  onError,
  onLoad,
  style,
}: RemoteLogoProps): React.JSX.Element | null {
  const [intrinsic, setIntrinsic] = useState<{uri: string; width: number; height: number} | null>(null);
  const [loadedSvg, setLoadedSvg] = useState<{uri: string; ast: JsxAST} | null>(null);
  const svgUri = isSvgArtworkUri(uri) ? uri : '';
  const callbacks = useRef({onError, onLoad});

  useEffect(() => {
    callbacks.current = {onError, onLoad};
  }, [onError, onLoad]);

  useEffect(() => {
    setLoadedSvg(null);
    if (!svgUri) {
      return;
    }
    let active = true;
    fetchText(svgUri).then(xml => {
      if (!active) {
        return;
      }
      const ast = xml ? parse(xml, inlineStyles) : null;
      if (ast?.tag !== 'svg' || !ast.children.some(child => typeof child !== 'string')) {
        callbacks.current.onError();
        return;
      }
      setLoadedSvg({uri: svgUri, ast});
      callbacks.current.onLoad?.();
    }).catch(() => {
      if (active) {
        callbacks.current.onError();
      }
    });
    return () => {
      active = false;
    };
  }, [svgUri]);

  const imageWidth = align === 'left' && intrinsic?.uri === uri
    ? Math.min(width, height * intrinsic.width / intrinsic.height) : width;
  if (svgUri) {
    return loadedSvg?.uri === svgUri ? (
      <SvgAst
        ast={loadedSvg.ast}
        override={{
          preserveAspectRatio: align === 'left' ? 'xMinYMid meet' : 'xMidYMid meet',
          width,
          height,
        }}
      />
    ) : null;
  }

  return (
    <Image
      source={{uri}}
      onError={onError}
      onLoad={event => {
        const source = event.nativeEvent.source;
        if (align === 'left' && source?.width > 0 && source?.height > 0) {
          setIntrinsic(previous => previous?.uri === uri && previous.width === source.width && previous.height === source.height
            ? previous : {uri, width: source.width, height: source.height});
        }
        onLoad?.();
      }}
      style={[{width: imageWidth, height, resizeMode: 'contain'}, style]}
    />
  );
}
