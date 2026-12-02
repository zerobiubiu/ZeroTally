import { beforeEach, describe, expect, it, vi } from 'vitest';
import { pickJsonFileText } from './native-io';

const { pickFileAsyncMock, pickDirectoryAsyncMock, shareMock } = vi.hoisted(() => ({
  pickFileAsyncMock: vi.fn(),
  pickDirectoryAsyncMock: vi.fn(),
  shareMock: vi.fn(),
}));

vi.mock('expo-file-system', () => ({
  File: {
    pickFileAsync: pickFileAsyncMock,
  },
  Directory: {
    pickDirectoryAsync: pickDirectoryAsyncMock,
  },
}));

vi.mock('react-native', () => ({
  Share: {
    share: shareMock,
  },
}));

describe('export/native-io pickJsonFileText（expo-file-system 58 契约）', () => {
  beforeEach(() => {
    pickFileAsyncMock.mockReset();
    pickDirectoryAsyncMock.mockReset();
    shareMock.mockReset();
  });

  it('按 { result, canceled } 包装契约正确读取选中的 JSON 文件文本', async () => {
    const textMock = vi.fn().mockResolvedValue('{"schemaVersion":8}');
    pickFileAsyncMock.mockResolvedValue({
      canceled: false,
      result: {
        name: 'ZeroTally-2026-12-01.json',
        uri: 'content://com.android.providers/document/ZeroTally-2026-12-01.json',
        text: textMock,
      },
    });

    const res = await pickJsonFileText();

    expect(pickFileAsyncMock).toHaveBeenCalledWith({
      mimeTypes: ['application/json', 'text/plain', '*/*'],
    });
    expect(textMock).toHaveBeenCalledTimes(1);
    expect(res).toEqual({
      cancelled: false,
      filename: 'ZeroTally-2026-12-01.json',
      content: '{"schemaVersion":8}',
    });
  });

  it('用户取消选择（canceled=true, result=null）时静默返回 cancelled: true 不抛错', async () => {
    pickFileAsyncMock.mockResolvedValue({
      canceled: true,
      result: null,
    });

    const res = await pickJsonFileText();

    expect(res).toEqual({ cancelled: true });
  });

  it('result 缺失或底层抛出取消错误时均安全返回 cancelled: true', async () => {
    pickFileAsyncMock.mockResolvedValueOnce({
      canceled: false,
      result: null,
    });
    expect(await pickJsonFileText()).toEqual({ cancelled: true });

    pickFileAsyncMock.mockRejectedValueOnce(new Error('User canceled picker'));
    expect(await pickJsonFileText()).toEqual({ cancelled: true });
  });

  it('file.name 为空时从 uri 安全解码文件名（遇非法百分号不抛 URIError）', async () => {
    pickFileAsyncMock.mockResolvedValueOnce({
      canceled: false,
      result: {
        name: '',
        uri: 'content://docs/primary/%E5%88%86%E7%B1%BB%E5%A4%87%E4%BB%BD.json',
        text: vi.fn().mockResolvedValue('{}'),
      },
    });
    const decoded = await pickJsonFileText();
    expect(decoded.filename).toBe('分类备份.json');

    pickFileAsyncMock.mockResolvedValueOnce({
      canceled: false,
      result: {
        name: '',
        uri: 'content://docs/bad%ZZname.json',
        text: vi.fn().mockResolvedValue('{}'),
      },
    });
    const raw = await pickJsonFileText();
    expect(raw.filename).toBe('bad%ZZname.json');
  });

  it('底层文件读取异常向上抛出而非吞掉', async () => {
    pickFileAsyncMock.mockResolvedValue({
      canceled: false,
      result: {
        name: 'broken.json',
        uri: 'content://docs/broken.json',
        text: vi.fn().mockRejectedValue(new Error('Permission denied')),
      },
    });

    await expect(pickJsonFileText()).rejects.toThrow('Permission denied');
  });
});
