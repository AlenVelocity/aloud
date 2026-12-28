export const files = {
  mac: (version: string) => `Aloud-${version}-mac-arm64.zip`,
  windows: (version: string) => `Aloud-${version}-windows-x64.zip`,
}

export function publishedVersion(release: unknown) {
  if (
    !release ||
    typeof release !== 'object' ||
    !('tag_name' in release) ||
    typeof release.tag_name !== 'string'
  )
    return
  const version = release.tag_name.match(/^v(\d+\.\d+\.\d+)$/)?.[1]
  if (!version || !('assets' in release) || !Array.isArray(release.assets)) return
  const names = new Set<unknown>()
  const assets: unknown[] = release.assets
  for (const asset of assets) {
    if (asset && typeof asset === 'object' && 'name' in asset) names.add(asset.name)
  }
  if (Object.values(files).every((filename) => names.has(filename(version)))) return version
}
