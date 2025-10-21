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

describe('Cross-Tab Flow Isolation', () => {
  beforeEach(() => {
    // Clear all storage before each test
    localStorage.clear()
    sessionStorage.clear()
    // Reset fetch mock
    ;(global.fetch as jest.Mock).mockClear()
  })

  test('should isolate flows between localStorage and sessionStorage', () => {
    const state1 = 'state-1'
    const state2 = 'state-2'

    // Start flow in localStorage
    const config1 = { ...authConfig, state: state1, storage: 'local' as const }
    render(
      <AuthProvider authConfig={config1}>
        <AuthConsumer />
      </AuthProvider>
    )

    // Start flow in sessionStorage
    const config2 = { ...authConfig, state: state2, storage: 'session' as const }
    render(
      <AuthProvider authConfig={config2}>
        <AuthConsumer />
      </AuthProvider>
    )

    // Check that transactions are stored in different storage types
    const localTransactionKey = `react-oauth2-code-pkce-transaction-${state1}`
    const sessionTransactionKey = `react-oauth2-code-pkce-transaction-${state2}`

    expect(localStorage.getItem(localTransactionKey)).toBeTruthy()
    expect(sessionStorage.getItem(sessionTransactionKey)).toBeTruthy()
    expect(localStorage.getItem(sessionTransactionKey)).toBeNull()
    expect(sessionStorage.getItem(localTransactionKey)).toBeNull()
  })

  test('should handle same state in different storage types', () => {
    const state = 'same-state'

    // Start flow in localStorage
    const config1 = { ...authConfig, state, storage: 'local' as const }
    render(
      <AuthProvider authConfig={config1}>
        <AuthConsumer />
      </AuthProvider>
    )

    // Start flow in sessionStorage with same state
    const config2 = { ...authConfig, state, storage: 'session' as const }
    render(
      <AuthProvider authConfig={config2}>
        <AuthConsumer />
      </AuthProvider>
    )

    // Both should exist in their respective storage types
    const localTransactionKey = `react-oauth2-code-pkce-transaction-${state}`
    const sessionTransactionKey = `react-oauth2-code-pkce-transaction-${state}`

    expect(localStorage.getItem(localTransactionKey)).toBeTruthy()
    expect(sessionStorage.getItem(sessionTransactionKey)).toBeTruthy()

    // They should contain different code verifiers
    const localTransaction = JSON.parse(localStorage.getItem(localTransactionKey)!)
    const sessionTransaction = JSON.parse(sessionStorage.getItem(sessionTransactionKey)!)

    expect(localTransaction.codeVerifier).not.toBe(sessionTransaction.codeVerifier)
  })

  test('should clean up expired transactions in both storage types', () => {
    const expiredState = 'expired-state'
    const recentState = 'recent-state'

    // Create expired transaction in localStorage
    const expiredLocalTransaction = {
      codeVerifier: 'expired-local-verifier',
      createdAt: Date.now() - (16 * 60 * 1000), // 16 minutes ago
      state: expiredState,
    }
    localStorage.setItem(`react-oauth2-code-pkce-transaction-${expiredState}`, 
      JSON.stringify(expiredLocalTransaction))

    // Create expired transaction in sessionStorage
    const expiredSessionTransaction = {
      codeVerifier: 'expired-session-verifier',
      createdAt: Date.now() - (16 * 60 * 1000), // 16 minutes ago
      state: expiredState,
    }
    sessionStorage.setItem(`react-oauth2-code-pkce-transaction-${expiredState}`, 
      JSON.stringify(expiredSessionTransaction))

    // Create recent transaction in localStorage
    const recentTransaction = {
      codeVerifier: 'recent-verifier',
      createdAt: Date.now() - (5 * 60 * 1000), // 5 minutes ago
      state: recentState,
    }
    localStorage.setItem(`react-oauth2-code-pkce-transaction-${recentState}`, 
      JSON.stringify(recentTransaction))

    // Start a new flow in localStorage (this should trigger cleanup)
    const config = { ...authConfig, state: 'new-state', storage: 'local' as const }
    render(
      <AuthProvider authConfig={config}>
        <AuthConsumer />
      </AuthProvider>
    )

    // Expired transaction in localStorage should be cleaned up
    expect(localStorage.getItem(`react-oauth2-code-pkce-transaction-${expiredState}`)).toBeNull()
    
    // Recent transaction in localStorage should still exist
    expect(localStorage.getItem(`react-oauth2-code-pkce-transaction-${recentState}`)).toBeTruthy()

    // Expired transaction in sessionStorage should still exist (not cleaned up by localStorage flow)
    expect(sessionStorage.getItem(`react-oauth2-code-pkce-transaction-${expiredState}`)).toBeTruthy()
  })

  test('should handle different storage key prefixes', () => {
    const state1 = 'state-1'
    const state2 = 'state-2'
    const prefix1 = 'app1-'
    const prefix2 = 'app2-'

    // Start flow with first prefix
    const config1 = { ...authConfig, state: state1, storageKeyPrefix: prefix1 }
    render(
      <AuthProvider authConfig={config1}>
        <AuthConsumer />
      </AuthProvider>
    )

    // Start flow with second prefix
    const config2 = { ...authConfig, state: state2, storageKeyPrefix: prefix2 }
    render(
      <AuthProvider authConfig={config2}>
        <AuthConsumer />
      </AuthProvider>
    )

    // Check that transactions are stored with different prefixes
    const transaction1Key = `${prefix1}react-oauth2-code-pkce-transaction-${state1}`
    const transaction2Key = `${prefix2}react-oauth2-code-pkce-transaction-${state2}`

    expect(localStorage.getItem(transaction1Key)).toBeTruthy()
    expect(localStorage.getItem(transaction2Key)).toBeTruthy()

    // Verify they contain different data
    const transaction1 = JSON.parse(localStorage.getItem(transaction1Key)!)
    const transaction2 = JSON.parse(localStorage.getItem(transaction2Key)!)

    expect(transaction1.state).toBe(state1)
    expect(transaction2.state).toBe(state2)
    expect(transaction1.codeVerifier).not.toBe(transaction2.codeVerifier)
  })

  test('should handle mixed storage types and prefixes', () => {
    const state1 = 'state-1'
    const state2 = 'state-2'
    const prefix1 = 'app1-'
    const prefix2 = 'app2-'

    // Start flow in localStorage with first prefix
    const config1 = { ...authConfig, state: state1, storage: 'local' as const, storageKeyPrefix: prefix1 }
    render(
      <AuthProvider authConfig={config1}>
        <AuthConsumer />
      </AuthProvider>
    )

    // Start flow in sessionStorage with second prefix
    const config2 = { ...authConfig, state: state2, storage: 'session' as const, storageKeyPrefix: prefix2 }
    render(
      <AuthProvider authConfig={config2}>
        <AuthConsumer />
      </AuthProvider>
    )

    // Check that transactions are stored in correct locations
    const localTransactionKey = `${prefix1}react-oauth2-code-pkce-transaction-${state1}`
    const sessionTransactionKey = `${prefix2}react-oauth2-code-pkce-transaction-${state2}`

    expect(localStorage.getItem(localTransactionKey)).toBeTruthy()
    expect(sessionStorage.getItem(sessionTransactionKey)).toBeTruthy()
    expect(localStorage.getItem(sessionTransactionKey)).toBeNull()
    expect(sessionStorage.getItem(localTransactionKey)).toBeNull()
  })
})