/*

 MIT License

 Copyright (c) 2024 Looker Data Sciences, Inc.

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
  MergeQueryEvent,
  MergeQueryRunFailEvent,
} from '../src/types'
import { LookerEmbedExSDK } from '../src/LookerEmbedExSDK'
import type { EmbedConnection } from '../src/EmbedConnection'
import {
  MockChattyHost,
  MockChattyHostConnection,
  MockHostBuilder,
  waitFor,
} from './test_utils'

describe('MergeQueryConnection', () => {
  let mockChattyHostConnection: MockChattyHostConnection
  let mockChattyHost: MockChattyHost
  let mockHostBuilder: MockHostBuilder

  const getConnection = async (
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
    return (await sdk.preload().build().connect()) as EmbedConnection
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

  it('runs a merge query', async () => {
    const chattySendSpy = jest.spyOn(mockChattyHostConnection, 'send')
    const connection = await getConnection()
    connection.asMergeQueryConnection().run()
    await waitFor(() => chattySendSpy.mock.calls.length > 0)
    expect(chattySendSpy).toHaveBeenCalledWith('merge:run', undefined)
  })

  it('runs a merge query from the deprecated run method', async () => {
    const chattySendSpy = jest.spyOn(mockChattyHostConnection, 'send')
    const connection = await getConnection()
    connection._pageType = 'merge'
    connection.run()
    await waitFor(() => chattySendSpy.mock.calls.length > 0)
    expect(chattySendSpy).toHaveBeenCalledWith('merge:run', undefined)
  })

  it('sends merge:run regardless of page type', async () => {
    // Merge Next availability is an instance feature-flag concern that the SDK
    // cannot detect, so the message is always sent. On a page that is not a
    // merge query nothing listens and it is dropped.
    const chattySendSpy = jest.spyOn(mockChattyHostConnection, 'send')
    const connection = await getConnection()
    connection._pageType = 'dashboards'
    connection.asMergeQueryConnection().run()
    await waitFor(() => chattySendSpy.mock.calls.length > 0)
    expect(chattySendSpy).toHaveBeenCalledWith('merge:run', undefined)
  })

  describe('event types', () => {
    // Handlers are registered on the builder and invoked by the chatty host.
    // These tests assert both the runtime delivery and - by typing the handler
    // parameters explicitly - the type contract, which is the real deliverable.
    const connectWithHandler = async (
      eventType: string,
      handler: (event: any) => void
    ) => {
      const createChattyBuilder = (url: string) => {
        mockHostBuilder._url = url
        return mockHostBuilder as unknown as ChattyHostBuilder
      }
      const sdk = new LookerEmbedExSDK(createChattyBuilder)
      sdk.init('myhost.com')
      await sdk
        .preload()
        .on(eventType as any, handler)
        .build()
        .connect()
    }

    it('delivers merge:ready, merge:run:start and merge:run:complete', async () => {
      const seen: string[] = []
      const handler = (event: MergeQueryEvent) => {
        seen.push(`${event.mergeQuery.client_id}`)
      }

      await connectWithHandler('merge:ready', handler)
      await connectWithHandler('merge:run:start', handler)
      await connectWithHandler('merge:run:complete', handler)

      mockHostBuilder.fireEventForHandler('merge:ready', {
        mergeQuery: { client_id: 'ready1', id: 1 },
      })
      mockHostBuilder.fireEventForHandler('merge:run:start', {
        mergeQuery: { client_id: 'start1', id: 1 },
      })
      mockHostBuilder.fireEventForHandler('merge:run:complete', {
        mergeQuery: { client_id: 'complete1', id: 1 },
      })

      expect(seen).toEqual(['ready1', 'start1', 'complete1'])
    })

    it('delivers merge:run:fail with an error message', async () => {
      let error: string | undefined
      let clientId: string | undefined

      await connectWithHandler(
        'merge:run:fail',
        (event: MergeQueryRunFailEvent) => {
          error = event.error
          clientId = event.mergeQuery.client_id
        }
      )

      mergeRunFailIsDistinctFromComplete()

      mockHostBuilder.fireEventForHandler('merge:run:fail', {
        error: 'Query execution failed',
        mergeQuery: { client_id: 'fail1', id: 'xyz' },
      })

      expect(error).toEqual('Query execution failed')
      expect(clientId).toEqual('fail1')
    })

    /**
     * Merge queries report failure with a dedicated event rather than a status
     * field on the completion event, unlike dashboards. Documented here so the
     * difference is not "fixed" by accident.
     */
    const mergeRunFailIsDistinctFromComplete = () => {
      const failEvent: MergeQueryRunFailEvent = {
        error: 'boom',
        mergeQuery: { client_id: 'abc', id: 1 },
        type: 'merge:run:fail',
      }
      const completeEvent: MergeQueryEvent = {
        mergeQuery: { client_id: 'abc', id: 1 },
        type: 'merge:run:complete',
      }
      expect('error' in failEvent).toBe(true)
      expect('error' in completeEvent).toBe(false)
    }
  })
})
