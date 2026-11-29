import {useCallback, useEffect, useRef, useState} from 'react';
import {providerManager} from '../services/ProviderManager';
import {getProviderCacheScope} from '../utils/providerCacheScope';

export const ALTADEFINIZIONE_PROVIDER = 'altadefinizionez';
type ArtworkField = 'poster' | 'background' | 'thumbnail';
type RecoveryState = {key: string; failed: string[]; remote?: string; exhausted?: boolean};
const EMPTY: string[] = [];
const MAX_ATTEMPTS = 3;
const pending = new Map<string, Promise<string | undefined>>();

const recover = (
  key: string,
  args: {
    link: string;
    field: ArtworkField;
    seasonNumber?: number;
    episodeNumber?: number;
    failedUrls: string[];
  },
) => {
  const inFlight = pending.get(key);
  if (inFlight) {return inFlight;}
  const {link, field, seasonNumber, episodeNumber, failedUrls} = args;
  const provider = ALTADEFINIZIONE_PROVIDER;
  const request = field === 'thumbnail'
    ? seasonNumber != null && episodeNumber != null
      ? providerManager.getEpisodeThumbnail({link, provider, seasonNumber, episodeNumber, failedUrls})
      : Promise.resolve(undefined)
    : providerManager.getArtwork({link, provider, fields: [field], failedUrls})
        .then(result => result[field]);
  const task = request.catch(() => undefined).finally(() => pending.delete(key));
  pending.set(key, task);
  return task;
};

export function useProviderArtworkRecovery({
  enabled, link, field, candidates, fallback, seasonNumber, episodeNumber,
}: {
  enabled: boolean;
  link?: string;
  field: ArtworkField;
  candidates: readonly (string | undefined)[];
  fallback?: readonly (string | undefined)[];
  seasonNumber?: number;
  episodeNumber?: number;
}) {
  const key = JSON.stringify([enabled ? getProviderCacheScope(ALTADEFINIZIONE_PROVIDER) : '',
    link, field, candidates, seasonNumber, episodeNumber]);
  const keyRef = useRef(key);
  keyRef.current = key;
  const [state, setState] = useState<RecoveryState>();
  const current = state?.key === key ? state : undefined;
  const failed = current?.failed ?? EMPTY;
  const preferred = [...candidates, current?.remote].find(uri => !!uri && !failed.includes(uri));
  const canRecover = enabled && !!link && !preferred && !current?.exhausted && failed.length <= MAX_ATTEMPTS;
  const uri = preferred || (!canRecover ? fallback?.find(value => !!value && !failed.includes(value)) : undefined);

  useEffect(() => {
    if (!canRecover || !link) {return;}
    let obsolete = false;
    const requestKey = JSON.stringify([key, failed]);
    recover(requestKey, {link, field, seasonNumber, episodeNumber, failedUrls: failed}).then(result => {
      if (obsolete) {return;}
      const remote = result?.trim();
      const valid = !!remote && /^https?:\/\//i.test(remote) && !failed.includes(remote);
      setState({key, failed, remote: valid ? remote : undefined, exhausted: !valid || failed.length === MAX_ATTEMPTS});
    });
    return () => {obsolete = true;};
  }, [canRecover, key, failed, link, field, seasonNumber, episodeNumber]);

  const onError = useCallback(() => {
    if (!enabled || !uri || keyRef.current !== key) {return;}
    setState(previous => {
      const previousForKey = previous?.key === key ? previous : undefined;
      const urls = previousForKey?.failed ?? EMPTY;
      return urls.includes(uri) ? previous : {...previousForKey, key, failed: [...urls, uri]};
    });
  }, [enabled, key, uri]);

  return {uri, onError, isResolving: canRecover};
}
