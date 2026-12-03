import {afterEach, expect, it, jest} from '@jest/globals';
import * as RNFS from '@dr.pogodin/react-native-fs';
import {StorageAccessFramework} from 'expo-file-system/legacy';
import {findDownloadedFileByBaseName} from '../src/lib/downloadLocation';

afterEach(() => {jest.restoreAllMocks();});

it('shares only pending row checks and leaves explicit download lookups fresh', async () => {
  type Files = Awaited<ReturnType<typeof RNFS.readDir>>;
  const location = {type: 'path', path: '/test-downloads'} as const;
  const files = [
    {name: 'episode.one.mp4', path: '/test-downloads/episode.one.mp4'},
    {name: 'episode.two.mkv', path: '/test-downloads/episode.two.mkv'},
  ] as Files;
  let finishRead!: (value: Files) => void;
  const pending = new Promise<Files>(resolve => {finishRead = resolve;});
  const read = jest.spyOn(RNFS, 'readDir').mockReturnValueOnce(pending).mockResolvedValue([]);

  const first = findDownloadedFileByBaseName(location, 'episode.one', true);
  const second = findDownloadedFileByBaseName(location, 'episode.two', true);
  expect(read).toHaveBeenCalledTimes(1);
  expect(await findDownloadedFileByBaseName(location, 'episode.one')).toBe(false);
  expect(read).toHaveBeenCalledTimes(2);

  finishRead(files);
  expect(await Promise.all([first, second])).toEqual(files.map(file => file.path));
  expect(await findDownloadedFileByBaseName(location, 'episode.one', true)).toBe(false);
  expect(read).toHaveBeenCalledTimes(3);
});

it('matches decoded SAF file names when several rows share a directory read', async () => {
  const location = {type: 'saf', uri: 'content://downloads/tree', label: 'Downloads'} as const;
  const file = 'content://downloads/document/Download%2Fepisode%20one.mp4';
  const read = jest.spyOn(StorageAccessFramework, 'readDirectoryAsync').mockResolvedValue([file]);

  expect(await Promise.all([
    findDownloadedFileByBaseName(location, 'episode one', true),
    findDownloadedFileByBaseName(location, 'episode two', true),
  ])).toEqual([file, false]);
  expect(read).toHaveBeenCalledTimes(1);
});
