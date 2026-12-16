import { beforeEach, describe, expect, it, vi } from 'vitest'

const { electronState, checkForUpdatesMock, downloadUpdateMock, updater } = vi.hoisted(
  () => ({
    electronState: { packaged: true, version: '0.1.10' },
    checkForUpdatesMock: vi.fn(),
    downloadUpdateMock: vi.fn(),
    updater: {
      autoDownload: true,
      autoInstallOnAppQuit: true,
      allowPrerelease: true,
      checkForUpdates: vi.fn(),
      downloadUpdate: vi.fn(),
      quitAndInstall: vi.fn()
    }
  })
)

vi.mock('electron', () => ({
  app: {
    getVersion: () => electronState.version,
    get isPackaged() {
      return electronState.packaged
    }
  },
  net: { fetch: vi.fn() },
  shell: { openExternal: vi.fn(async () => undefined) }
}))

// Simulate Node dynamic import of a CommonJS module whose named export
// detection failed (only `default` is available in the namespace).
vi.mock('electron-updater', () => ({
  autoUpdater: undefined,
  default: { autoUpdater: updater }
}))

import { UpdateService } from '../src/main/services/updateService'

beforeEach(() => {
  electronState.packaged = true
  electronState.version = '0.1.10'
  checkForUpdatesMock.mockReset()
  downloadUpdateMock.mockReset()
  updater.checkForUpdates = checkForUpdatesMock
  updater.downloadUpdate = downloadUpdateMock
  updater.autoDownload = true
  updater.autoInstallOnAppQuit = true
  updater.allowPrerelease = true
})

describe('electron-updater CommonJS interop', () => {
  it('loads autoUpdater from the default export when no named export exists', async () => {
    checkForUpdatesMock.mockResolvedValue({ updateInfo: { version: '0.1.11' } })
    downloadUpdateMock.mockResolvedValue([])

    const result = await new UpdateService().download()

    expect(result.ok).toBe(true)
    expect(result.readyToInstall).toBe(true)
    expect(updater.autoDownload).toBe(false)
    expect(updater.autoInstallOnAppQuit).toBe(false)
    expect(downloadUpdateMock).toHaveBeenCalledTimes(1)
  })
})
