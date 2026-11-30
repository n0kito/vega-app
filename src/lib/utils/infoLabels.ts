function labelKey(label: string) {
  return label.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();
}

export function uniqueInfoLabels(
  labels: readonly string[],
  excluded: readonly string[] = [],
) {
  const seen = new Set(excluded.map(labelKey));
  const unique: string[] = [];
  for (const label of labels) {
    const key = labelKey(label);
    if (key && !seen.has(key)) {
      seen.add(key);
      unique.push(label.trim());
    }
  }
  return unique;
}

export function getInfoBadges(
  localizedGenres: readonly string[],
  localizedTags: readonly string[],
) {
  const badgeGenres = uniqueInfoLabels(localizedGenres).slice(0, 2);
  const badgeTags = uniqueInfoLabels(localizedTags, badgeGenres).slice(0, 3);
  return {badgeGenres, badgeTags};
}
