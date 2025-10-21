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

describe('Concurrent Authorization Flows', () => {
  beforeEach(() => {
    // Clear all storage before each test
    localStorage.clear()
    sessionStorage.clear()
    // Reset fetch mock
    ;(global.fetch as jest.Mock).mockClear()
  })

  test('should handle multiple concurrent flows with different states', async () => {
    const state1 = 'state-1'
    const state2 = 'state-2'
    const code1 = 'code-1'
    const code2 = 'code-2'

    // Simulate first flow
    const config1 = { ...authConfig, state: state1, autoLogin: false }
    const { rerender } = render(
      <AuthProvider authConfig={config1}>
        <AuthConsumer />
      </AuthProvider>
    )

    // Manually trigger first login
    const firstLoginButton = document.querySelector('button[type="button"]:last-child') as HTMLButtonElement
    firstLoginButton.click()

    // Wait for first flow to start
    await waitFor(() => {
      expect(window.location.assign).toHaveBeenCalledWith(
        expect.stringMatching(/state=state-1/)
      )
    })

    // Simulate second flow starting before first completes
    const config2 = { ...authConfig, state: state2, autoLogin: false }
    rerender(
      <AuthProvider authConfig={config2}>
        <AuthConsumer />
      </AuthProvider>
    )

    // Manually trigger second login
    const secondLoginButton = document.querySelector('button[type="button"]:last-child') as HTMLButtonElement
    secondLoginButton.click()

    // Wait for second flow to start
    await waitFor(() => {
      expect(window.location.assign).toHaveBeenCalledWith(
        expect.stringMatching(/state=state-2/)
      )
    })

    // Simulate callbacks for both flows
    window.location.search = `?code=${code1}&state=${state1}`
    
    // First flow should succeed
    await waitFor(() => {
      expect(global.fetch).toHaveBeenCalledWith('myTokenEndpoint', expect.objectContaining({
        body: expect.stringContaining(`code=${code1}`),
      }))
    })

    // Reset fetch mock for second flow
    ;(global.fetch as jest.Mock).mockClear()
    
    // Simulate second flow callback
    window.location.search = `?code=${code2}&state=${state2}`
    
    // Second flow should also succeed
    await waitFor(() => {
      expect(global.fetch).toHaveBeenCalledWith('myTokenEndpoint', expect.objectContaining({
        body: expect.stringContaining(`code=${code2}`),
      }))
    })
  })

  test('should isolate storage between different flows', () => {
    const state1 = 'state-1'
    const state2 = 'state-2'

    // Start first flow
    const config1 = { ...authConfig, state: state1 }
    render(
      <AuthProvider authConfig={config1}>
        <AuthConsumer />
      </AuthProvider>
    )

    // Check that first transaction is stored
    const transaction1Key = `react-oauth2-code-pkce-transaction-${state1}`
    expect(localStorage.getItem(transaction1Key)).toBeTruthy()

    // Start second flow
    const config2 = { ...authConfig, state: state2 }
    render(
      <AuthProvider authConfig={config2}>
        <AuthConsumer />
      </AuthProvider>
    )

    // Check that both transactions are stored separately
    const transaction2Key = `react-oauth2-code-pkce-transaction-${state2}`
    expect(localStorage.getItem(transaction1Key)).toBeTruthy()
    expect(localStorage.getItem(transaction2Key)).toBeTruthy()

    // Verify they contain different data
    const transaction1 = JSON.parse(localStorage.getItem(transaction1Key)!)
    const transaction2 = JSON.parse(localStorage.getItem(transaction2Key)!)
    
    expect(transaction1.state).toBe(state1)
    expect(transaction2.state).toBe(state2)
    expect(transaction1.codeVerifier).not.toBe(transaction2.codeVerifier)
  })

  test('should handle out-of-order callbacks correctly', async () => {
    const state1 = 'state-1'
    const state2 = 'state-2'
    const code1 = 'code-1'
    const code2 = 'code-2'

    // Start both flows
    const config1 = { ...authConfig, state: state1 }
    render(
      <AuthProvider authConfig={config1}>
        <AuthConsumer />
      </AuthProvider>
    )

    const config2 = { ...authConfig, state: state2 }
    render(
      <AuthProvider authConfig={config2}>
        <AuthConsumer />
      </AuthProvider>
    )

    // Simulate second flow callback first (out of order)
    window.location.search = `?code=${code2}&state=${state2}`
    
    await waitFor(() => {
      expect(global.fetch).toHaveBeenCalledWith('myTokenEndpoint', expect.objectContaining({
        body: expect.stringContaining(`code=${code2}`),
      }))
    })

    // Verify second transaction is cleaned up
    const transaction2Key = `react-oauth2-code-pkce-transaction-${state2}`
    expect(localStorage.getItem(transaction2Key)).toBeNull()

    // First transaction should still exist
    const transaction1Key = `react-oauth2-code-pkce-transaction-${state1}`
    expect(localStorage.getItem(transaction1Key)).toBeTruthy()

    // Reset fetch mock for first flow
    ;(global.fetch as jest.Mock).mockClear()
    
    // Simulate first flow callback
    window.location.search = `?code=${code1}&state=${state1}`
    
    await waitFor(() => {
      expect(global.fetch).toHaveBeenCalledWith('myTokenEndpoint', expect.objectContaining({
        body: expect.stringContaining(`code=${code1}`),
      }))
    })

    // Verify first transaction is also cleaned up
    expect(localStorage.getItem(transaction1Key)).toBeNull()
  })

  test('should generate unique state when not provided', () => {
    const config = { ...authConfig, state: undefined }
    render(
      <AuthProvider authConfig={config}>
        <AuthConsumer />
      </AuthProvider>
    )

    // Check that a transaction was created with a generated state
    const transactionKeys = Object.keys(localStorage).filter(key => 
      key.startsWith('react-oauth2-code-pkce-transaction-')
    )
    expect(transactionKeys).toHaveLength(1)
    
    const transaction = JSON.parse(localStorage.getItem(transactionKeys[0])!)
    expect(transaction.state).toBeTruthy()
    expect(transaction.state).toMatch(/^[A-Za-z0-9]{32}$/) // 32 character random string
  })

  test('should clean up expired transactions', () => {
    const expiredState = 'expired-state'
    const recentState = 'recent-state'

    // Create an expired transaction (older than 15 minutes)
    const expiredTransaction = {
      codeVerifier: 'expired-verifier',
      createdAt: Date.now() - (16 * 60 * 1000), // 16 minutes ago
      state: expiredState,
    }
    localStorage.setItem(`react-oauth2-code-pkce-transaction-${expiredState}`, 
      JSON.stringify(expiredTransaction))

    // Create a recent transaction
    const recentTransaction = {
      codeVerifier: 'recent-verifier',
      createdAt: Date.now() - (5 * 60 * 1000), // 5 minutes ago
      state: recentState,
    }
    localStorage.setItem(`react-oauth2-code-pkce-transaction-${recentState}`, 
      JSON.stringify(recentTransaction))

    // Start a new flow (this should trigger cleanup)
    const config = { ...authConfig, state: 'new-state' }
    render(
      <AuthProvider authConfig={config}>
        <AuthConsumer />
      </AuthProvider>
    )

    // Expired transaction should be cleaned up
    expect(localStorage.getItem(`react-oauth2-code-pkce-transaction-${expiredState}`)).toBeNull()
    
    // Recent transaction should still exist
    expect(localStorage.getItem(`react-oauth2-code-pkce-transaction-${recentState}`)).toBeTruthy()
  })

  test('should handle corrupted transaction data gracefully', () => {
    const corruptedState = 'corrupted-state'
    
    // Create corrupted transaction data
    localStorage.setItem(`react-oauth2-code-pkce-transaction-${corruptedState}`, 
      'invalid-json-data')

    // Start a new flow (this should trigger cleanup)
    const config = { ...authConfig, state: 'new-state' }
    render(
      <AuthProvider authConfig={config}>
        <AuthConsumer />
      </AuthProvider>
    )

    // Corrupted transaction should be cleaned up
    expect(localStorage.getItem(`react-oauth2-code-pkce-transaction-${corruptedState}`)).toBeNull()
  })
})