import '@testing-library/jest-dom'
import { render, waitFor } from '@testing-library/react'
import React from 'react'
import { AuthProvider } from '../src'
import type { TTokenResponse } from '../src/types'
import { AuthConsumer, authConfig } from './test-utils'

// Mock fetch for token requests
// @ts-ignore
global.fetch = jest.fn(() =>
  Promise.resolve({
    ok: true,
    json: () =>
      Promise.resolve<TTokenResponse>({
        scope: 'value',
        refresh_token: '1234',
        token_type: 'dummy',
        access_token:
          'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIiwibmFtZSI6IkpvaG4gRG9lIiwiaWF0IjoxNTE2MjM5MDIyfQ.Sfl',
      }),
  })
)

describe('Backward Compatibility', () => {
  beforeEach(() => {
    // Clear all storage before each test
    localStorage.clear()
    sessionStorage.clear()
    // Reset fetch mock
    ;(global.fetch as jest.Mock).mockClear()
  })

  test('should work with single flow as before', async () => {
    const state = 'testState'
    const code = 'testCode'

    // Start single flow
    const config = { ...authConfig, state }
    render(
      <AuthProvider authConfig={config}>
        <AuthConsumer />
      </AuthProvider>
    )

    // Verify transaction is created
    const transactionKey = `react-oauth2-code-pkce-transaction-${state}`
    expect(localStorage.getItem(transactionKey)).toBeTruthy()

    const transaction = JSON.parse(localStorage.getItem(transactionKey)!)
    expect(transaction.state).toBe(state)
    expect(transaction.codeVerifier).toBeTruthy()
    expect(transaction.createdAt).toBeTruthy()

    // Simulate callback
    window.location.search = `?code=${code}&state=${state}`

    // Should succeed
    await waitFor(() => {
      expect(global.fetch).toHaveBeenCalledWith('myTokenEndpoint', expect.objectContaining({
        body: expect.stringContaining(`code=${code}`),
      }))
    })

    // Transaction should be cleaned up after successful token exchange
    expect(localStorage.getItem(transactionKey)).toBeNull()
  })

  test('should work with popup method as before', async () => {
    // Set window size to make test predictable
    global.innerWidth = 1200
    global.innerHeight = 800

    const config = { ...authConfig, loginMethod: 'popup' as const }
    render(
      <AuthProvider authConfig={config}>
        <AuthConsumer />
      </AuthProvider>
    )

    await waitFor(() => {
      expect(window.open).toHaveBeenCalledWith(
        expect.stringMatching(
          /^myAuthEndpoint\?response_type=code&client_id=myClientID&redirect_uri=http%3A%2F%2Flocalhost%2F&code_challenge=.{43}&code_challenge_method=S256&scope=someScope\+openid&state=testState/gm
        ),
        'loginPopup',
        'width=600,height=600,top=100,left=300'
      )
    })
  })

  test('should work with replace method as before', async () => {
    const config = { ...authConfig, loginMethod: 'replace' as const }
    render(
      <AuthProvider authConfig={config}>
        <AuthConsumer />
      </AuthProvider>
    )

    await waitFor(() => {
      expect(window.location.replace).toHaveBeenCalledWith(
        expect.stringMatching(
          /^myAuthEndpoint\?response_type=code&client_id=myClientID&redirect_uri=http%3A%2F%2Flocalhost%2F&code_challenge=.{43}&code_challenge_method=S256&scope=someScope\+openid&state=testState/gm
        )
      )
    })
  })

  test('should work with custom state as before', async () => {
    const customState = 'custom-state'
    const code = 'testCode'

    const config = { ...authConfig }
    render(
      <AuthProvider authConfig={config}>
        <AuthConsumer />
      </AuthProvider>
    )

    // Simulate login with custom state
    const authConsumer = document.querySelector('button[type="button"]') as HTMLButtonElement
    authConsumer.click()

    // Wait for redirect
    await waitFor(() => {
      expect(window.location.assign).toHaveBeenCalledWith(
        expect.stringMatching(/state=custom-state/)
      )
    })
  })

  test('should work with additional parameters as before', async () => {
    const additionalParams = { customParam: 'customValue' }
    const config = { ...authConfig, extraAuthParameters: additionalParams }
    
    render(
      <AuthProvider authConfig={config}>
        <AuthConsumer />
      </AuthProvider>
    )

    await waitFor(() => {
      expect(window.location.assign).toHaveBeenCalledWith(
        expect.stringMatching(/customParam=customValue/)
      )
    })
  })

  test('should work with different storage types as before', async () => {
    const state = 'testState'
    const code = 'testCode'

    // Test localStorage
    const localConfig = { ...authConfig, state, storage: 'local' as const }
    const { rerender } = render(
      <AuthProvider authConfig={localConfig}>
        <AuthConsumer />
      </AuthProvider>
    )

    expect(localStorage.getItem(`react-oauth2-code-pkce-transaction-${state}`)).toBeTruthy()
    expect(sessionStorage.getItem(`react-oauth2-code-pkce-transaction-${state}`)).toBeNull()

    // Test sessionStorage
    rerender(
      <AuthProvider authConfig={{ ...localConfig, storage: 'session' as const }}>
        <AuthConsumer />
      </AuthProvider>
    )

    expect(sessionStorage.getItem(`react-oauth2-code-pkce-transaction-${state}`)).toBeTruthy()
  })

  test('should work with different storage key prefixes as before', async () => {
    const state = 'testState'
    const prefix = 'myapp-'

    const config = { ...authConfig, state, storageKeyPrefix: prefix }
    render(
      <AuthProvider authConfig={config}>
        <AuthConsumer />
      </AuthProvider>
    )

    const transactionKey = `${prefix}react-oauth2-code-pkce-transaction-${state}`
    expect(localStorage.getItem(transactionKey)).toBeTruthy()
  })

  test('should work with autoLogin as before', async () => {
    const config = { ...authConfig, autoLogin: true }
    render(
      <AuthProvider authConfig={config}>
        <AuthConsumer />
      </AuthProvider>
    )

    await waitFor(() => {
      expect(window.location.assign).toHaveBeenCalledWith(
        expect.stringMatching(/myAuthEndpoint/)
      )
    })
  })

  test('should work with decodeToken as before', async () => {
    const config = { ...authConfig, decodeToken: true }
    render(
      <AuthProvider authConfig={config}>
        <AuthConsumer />
      </AuthProvider>
    )

    // Should not throw any errors
    expect(() => render(
      <AuthProvider authConfig={config}>
        <AuthConsumer />
      </AuthProvider>
    )).not.toThrow()
  })

  test('should work with clearURL as before', async () => {
    // Set up URL with parameters
    window.location.search = '?code=testCode&state=testState'
    window.history.replaceState = jest.fn()

    const config = { ...authConfig, clearURL: true }
    render(
      <AuthProvider authConfig={config}>
        <AuthConsumer />
      </AuthProvider>
    )

    // Should not throw any errors
    expect(() => render(
      <AuthProvider authConfig={config}>
        <AuthConsumer />
      </AuthProvider>
    )).not.toThrow()
  })

  test('should maintain existing error handling behavior', async () => {
    // Test with missing code
    window.location.search = '?state=testState'
    
    const config = { ...authConfig, state: 'testState' }
    render(
      <AuthProvider authConfig={config}>
        <AuthConsumer />
      </AuthProvider>
    )

    await waitFor(() => {
      const errorElement = document.querySelector('[aria-label="error"]')
      expect(errorElement).toHaveTextContent("Parameter 'code' not found in URL")
    })
  })

  test('should maintain existing state validation behavior', async () => {
    // Test with mismatched state
    window.location.search = '?code=testCode&state=wrongState'
    
    const config = { ...authConfig, state: 'correctState' }
    render(
      <AuthProvider authConfig={config}>
        <AuthConsumer />
      </AuthProvider>
    )

    await waitFor(() => {
      const errorElement = document.querySelector('[aria-label="error"]')
      expect(errorElement).toHaveTextContent('"state" value received from authentication server does not match any stored transaction')
    })
  })
})