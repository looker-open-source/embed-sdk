/*

 MIT License

 Copyright (c) 2025 Looker Data Sciences, Inc.

 Permission is hereby granted, free of charge, to any person obtaining a copy
 of this software and associated documentation files (the "Software"), to deal
 in the Software without restriction, including without limitation the rights
 to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
 copies of the Software, and to permit persons to whom the Software is
 furnished to do so, subject to the following conditions:

 The above copyright notice and this permission notice shall be included in all
 copies or substantial portions of the Software.

 THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
 AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
 SOFTWARE.

 */

import mock from 'xhr-mock'
import type { ChattyHostBuilder } from '@looker/chatty'
import type {
  CookielessCallback,
  CookielessRequestInit,
  GenerateTokensCallback,
  LookerAuthConfig,
} from '../src/types'
import { LookerEmbedExSDK } from '../src/LookerEmbedExSDK'
import type { EmbedConnection } from '../src/EmbedConnection'
import {
  MockChattyHost,
  MockChattyHostConnection,
  MockHostBuilder,
  waitFor,
} from './test_utils'

describe('ExploreConnection', () => {
  let mockChattyHostConnection: MockChattyHostConnection
  let mockChattyHost: MockChattyHost
  let mockHostBuilder: MockHostBuilder

  const getExploreConnection = async (
    options: {
      apiHost?: string
      auth?: string | LookerAuthConfig
      acquireSession?: string | CookielessRequestInit | CookielessCallback
      generateTokens?: string | CookielessRequestInit | GenerateTokensCallback
    } = {}
  ) => {
    const {
      apiHost = 'myhost.com',
      auth,
      acquireSession,
      generateTokens,
    } = options
    const createChattyBuilder = (url: string) => {
      mockHostBuilder._url = url
      return mockHostBuilder as unknown as ChattyHostBuilder
    }
    const sdk = new LookerEmbedExSDK(createChattyBuilder)
    if (acquireSession && generateTokens) {
      sdk.initCookieless(apiHost, acquireSession, generateTokens)
    } else {
      sdk.init(apiHost, auth)
    }
    const connection = (await sdk
      .preload()
      .build()
      .connect()) as EmbedConnection
    return connection.asExploreConnection()
  }

  beforeEach(() => {
    mock.setup()
    mockChattyHostConnection = new MockChattyHostConnection()
    mockChattyHost = new MockChattyHost()
    mockChattyHost._hostConnection = mockChattyHostConnection
    mockHostBuilder = new MockHostBuilder()
    mockHostBuilder._chattyHost = mockChattyHost
  })

  afterEach(() => mock.teardown())

  it('runs an explore', async () => {
    const chattySendSpy = jest.spyOn(mockChattyHostConnection, 'send')
    const connection = await getExploreConnection()
    connection.run()
    await waitFor(() => chattySendSpy.mock.calls.length > 0)
    // Legacy Explore and Explore Next both accept `explore:run`; `look:run`
    // remains only as a Looker side alias.
    expect(chattySendSpy).toHaveBeenCalledWith('explore:run', undefined)
  })

  it('updates explore filters', async () => {
    const chattySendSpy = jest.spyOn(mockChattyHostConnection, 'send')
    const connection = await getExploreConnection()
    connection.updateFilters({ state: 'Califonia' })
    await waitFor(() => chattySendSpy.mock.calls.length > 0)
    expect(chattySendSpy).toHaveBeenCalledWith('explore:filters:update', {
      filters: {
        state: 'Califonia',
      },
    })
  })

  it('deletes explore filters', async () => {
    const chattySendSpy = jest.spyOn(mockChattyHostConnection, 'send')
    const connection = await getExploreConnection()
    connection.updateFilters(
      { state: 'Califonia' },
      { deleteFilters: ['city'] }
    )
    await waitFor(() => chattySendSpy.mock.calls.length > 0)
    expect(chattySendSpy).toHaveBeenCalledWith('explore:filters:update', {
      deleteFilters: ['city'],
      filters: {
        state: 'Califonia',
      },
    })
  })

  it('deletes explore filters without updating any', async () => {
    const chattySendSpy = jest.spyOn(mockChattyHostConnection, 'send')
    const connection = await getExploreConnection()
    connection.updateFilters({}, { deleteFilters: ['city', 'state'] })
    await waitFor(() => chattySendSpy.mock.calls.length > 0)
    expect(chattySendSpy).toHaveBeenCalledWith('explore:filters:update', {
      deleteFilters: ['city', 'state'],
      filters: {},
    })
  })

  it('runs the query after updating filters when execute is set', async () => {
    const chattySendSpy = jest.spyOn(mockChattyHostConnection, 'send')
    const connection = await getExploreConnection()
    connection.updateFilters({ state: 'Califonia' }, { execute: true })
    await waitFor(() => chattySendSpy.mock.calls.length > 0)
    expect(chattySendSpy).toHaveBeenCalledWith('explore:filters:update', {
      execute: true,
      filters: {
        state: 'Califonia',
      },
    })
  })

  it('omits execute and deleteFilters when not supplied', async () => {
    // Looker treats a missing `execute` differently from `execute: false`, so
    // the SDK must not send the key unless the caller asked for it.
    const chattySendSpy = jest.spyOn(mockChattyHostConnection, 'send')
    const connection = await getExploreConnection()
    connection.updateFilters({ state: 'Califonia' }, {})
    await waitFor(() => chattySendSpy.mock.calls.length > 0)
    expect(chattySendSpy).toHaveBeenCalledWith('explore:filters:update', {
      filters: {
        state: 'Califonia',
      },
    })
  })

  it('sends execute false when explicitly requested', async () => {
    const chattySendSpy = jest.spyOn(mockChattyHostConnection, 'send')
    const connection = await getExploreConnection()
    connection.updateFilters({ state: 'Califonia' }, { execute: false })
    await waitFor(() => chattySendSpy.mock.calls.length > 0)
    expect(chattySendSpy).toHaveBeenCalledWith('explore:filters:update', {
      execute: false,
      filters: {
        state: 'Califonia',
      },
    })
  })
})
