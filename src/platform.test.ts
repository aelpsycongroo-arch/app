import { beforeEach, describe, expect, it, vi } from 'vitest';

const fs = vi.hoisted(() => ({ writeFile: vi.fn() }));
const share = vi.hoisted(() => ({ share: vi.fn() }));
vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => true } }));
vi.mock('@capacitor/filesystem', () => ({ Directory: { Documents: 'DOCUMENTS', Cache: 'CACHE' }, Encoding: { UTF8: 'utf8' }, Filesystem: fs }));
vi.mock('@capacitor/share', () => ({ Share: share }));

import { saveBinaryFile, saveTextFile } from './platform';

const bytes = new Uint8Array([37, 80, 68, 70]);

describe('saving files in the Android app', () => {
  beforeEach(() => {
    fs.writeFile.mockReset().mockImplementation(async (o: { path: string; directory: string }) => ({ uri: `file:///${o.directory}/${o.path}` }));
    share.share.mockReset().mockResolvedValue({});
  });

  it('saves to Documents/WarehouseBlueprint, then offers the share sheet', async () => {
    const r = await saveBinaryFile('111_дараалал.pdf', bytes, 'application/pdf');
    expect(r.savedTo).toBe('Documents/WarehouseBlueprint/111_дараалал.pdf');
    expect(fs.writeFile).toHaveBeenCalledWith(expect.objectContaining({ directory: 'DOCUMENTS', path: 'WarehouseBlueprint/111_дараалал.pdf', recursive: true, data: btoa('%PDF') }));
    expect(share.share).toHaveBeenCalledWith({ title: '111_дараалал.pdf', files: ['file:///CACHE/111_дараалал.pdf'] });
  });

  it('closing the share sheet is not an error', async () => {
    share.share.mockRejectedValue(new Error('Share canceled'));
    await expect(saveBinaryFile('a.pdf', bytes, 'application/pdf')).resolves.toEqual({ savedTo: 'Documents/WarehouseBlueprint/a.pdf' });
  });

  it('without access to Documents it still shares, and a cancel is still not an error', async () => {
    fs.writeFile.mockImplementation(async (o: { path: string; directory: string }) => {
      if (o.directory === 'DOCUMENTS') throw new Error('Permission denied');
      return { uri: `file:///CACHE/${o.path}` };
    });
    share.share.mockRejectedValue(new Error('Share canceled'));
    await expect(saveTextFile('b.json', '{}', 'application/json')).resolves.toEqual({ savedTo: undefined });
    share.share.mockRejectedValue(new Error('No app can handle this'));
    await expect(saveTextFile('b.json', '{}', 'application/json')).rejects.toThrow('No app can handle this');
  });
});
