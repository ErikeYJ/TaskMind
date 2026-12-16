import { beforeEach, describe, expect, it, vi } from 'vitest'

const {
  electronState,
  checkForUpdatesMock,
  downloadUpdateMock,
  quitAndInstallMock,
  autoUpdaterMock
} = vi.hoisted(() => ({
  electronState: { packaged: true, version: '0.1.8' },
  checkForUpdatesMock: vi.fn(),
  downloadUpdateMock: vi.fn(),
  quitAndInstallMock: vi.fn(),
  autoUpdaterMock: {
    autoDownload: true,
    autoInstallOnAppQuit: true,
    allowPrerelease: true,
    checkForUpdates: vi.fn(),
    downloadUpdate: vi.fn(),
    quitAndInstall: vi.fn()
  }
}))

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

vi.mock('electron-updater', () => ({
  autoUpdater: autoUpdaterMock
}))

import { UpdateService } from '../src/main/services/updateService'

beforeEach(() => {
  electronState.packaged = true
  electronState.version = '0.1.8'
  checkForUpdatesMock.mockReset()
  downloadUpdateMock.mockReset()
  quitAndInstallMock.mockReset()
  autoUpdaterMock.checkForUpdates = checkForUpdatesMock
  autoUpdaterMock.downloadUpdate = downloadUpdateMock
  autoUpdaterMock.quitAndInstall = quitAndInstallMock
  autoUpdaterMock.autoDownload = true
  autoUpdaterMock.autoInstallOnAppQuit = true
  autoUpdaterMock.allowPrerelease = true
})

describe('automatic update install', () => {
  it('downloads a newer version and disables silent behavior', async () => {
    checkForUpdatesMock.mockResolvedValue({
      updateInfo: { version: '0.1.9' }
    })
    downloadUpdateMock.mockResolvedValue([])

    const result = await new UpdateService().download()

    expect(result.ok).toBe(true)
    expect(result.readyToInstall).toBe(true)
    expect(result.message).toContain('0.1.9')
    expect(autoUpdaterMock.autoDownload).toBe(false)
    expect(autoUpdaterMock.autoInstallOnAppQuit).toBe(false)
    expect(autoUpdaterMock.allowPrerelease).toBe(false)
    expect(downloadUpdateMock).toHaveBeenCalledTimes(1)
  })

  it('does nothing when already on the latest version', async () => {
    checkForUpdatesMock.mockResolvedValue({
      updateInfo: { version: '0.1.8' }
    })
    const result = await new UpdateService().download()
    expect(result.ok).toBe(false)
    expect(result.fallbackToRelease).toBe(false)
    expect(downloadUpdateMock).not.toHaveBeenCalled()
  })

  it('returns a release fallback when downloading fails', async () => {
    checkForUpdatesMock.mockRejectedValue(new Error('network down'))
    const result = await new UpdateService().download()
    expect(result.ok).toBe(false)
    expect(result.fallbackToRelease).toBe(true)
    expect(result.message).toContain('network down')
  })

  it('keeps automatic install unavailable in development mode', async () => {
    electronState.packaged = false
    const result = await new UpdateService().download()
    expect(result.ok).toBe(false)
    expect(result.fallbackToRelease).toBe(true)
    expect(checkForUpdatesMock).not.toHaveBeenCalled()
  })

  it('installs a downloaded update only after explicit user action', async () => {
    const service = new UpdateService()
    const installed = await service.install()
    expect(installed.ok).toBe(true)
    expect(quitAndInstallMock).toHaveBeenCalledWith(false, true)

    electronState.packaged = false
    const devResult = await new UpdateService().install()
    expect(devResult.ok).toBe(false)
  })
})
