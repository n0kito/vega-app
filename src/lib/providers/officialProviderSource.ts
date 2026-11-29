import type {
  ProviderExtension,
  ProviderSource,
} from '../storage/extensionStorage';

export const OFFICIAL_PROVIDER_SOURCE: ProviderSource = {
  // The author also identifies existing settings, caches and selected providers.
  author: 'Nokitomo',
  url: 'https://raw.githubusercontent.com/n0kito/vega-providers/refs/heads/main',
  isDefault: true,
};

const legacySourceUrl =
  /^https:\/\/raw\.githubusercontent\.com\/nokitom[o0]\/vega-providers\/(?:refs\/heads\/)?main\/?$/i;
const legacyIconUrl =
  /^https:\/\/cdn\.jsdelivr\.net\/gh\/nokitom[o0]\/vega-providers@main\/assets\//i;

export const redirectOfficialProviderSource = <T extends {url: string}>(
  source: T,
): T =>
  legacySourceUrl.test(source.url)
    ? {...source, url: OFFICIAL_PROVIDER_SOURCE.url}
    : source;

export const redirectOfficialProvider = (
  provider: ProviderExtension,
): ProviderExtension => {
  if (!provider.source) {
    return provider;
  }
  const source = redirectOfficialProviderSource(provider.source);
  if (source === provider.source) {
    return provider;
  }
  const icon = provider.icon?.replace(
    legacyIconUrl,
    'https://cdn.jsdelivr.net/gh/n0kito/vega-providers@main/assets/',
  );
  return {...provider, source, icon};
};
