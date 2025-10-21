import '@testing-library/jest-dom'
import { render, waitFor } from '@testing-library/react'
import React from 'react'
import { AuthProvider } from '../src'
import { cleanupExpiredTransactions } from '../src/authentication'
import { createInternalConfig } from '../src/authConfig'
import { authConfig } from './test-utils'

describe('Expired Transaction Cleanup', () => {
  beforeEach(() => {
    // Clear all storage before each test
    localStorage.clear()
    sessionStorage.clear()
  })

  test('should clean up expired transactions', () => {
    const now = Date.now()
    const expiredState = 'expired-state'
    const recentState = 'recent-state'
    const veryOldState = 'very-old-state'

    // Create expired transaction (16 minutes ago)
    const expiredTransaction = {
      codeVerifier: 'expired-verifier',
      createdAt: now - (16 * 60 * 1000),
      state: expiredState,
    }
    localStorage.setItem(`react-oauth2-code-pkce-transaction-${expiredState}`, 
      JSON.stringify(expiredTransaction))

    // Create recent transaction (5 minutes ago)
    const recentTransaction = {
      codeVerifier: 'recent-verifier',
      createdAt: now - (5 * 60 * 1000),
      state: recentState,
    }
    localStorage.setItem(`react-oauth2-code-pkce-transaction-${recentState}`, 
      JSON.stringify(recentTransaction))

    // Create very old transaction (1 hour ago)
    const veryOldTransaction = {
      codeVerifier: 'very-old-verifier',
      createdAt: now - (60 * 60 * 1000),
      state: veryOldState,
    }
    localStorage.setItem(`react-oauth2-code-pkce-transaction-${veryOldState}`, 
      JSON.stringify(veryOldTransaction))

    // Run cleanup
    const internalConfig = createInternalConfig(authConfig)
    cleanupExpiredTransactions(internalConfig)

    // Expired transactions should be cleaned up
    expect(localStorage.getItem(`react-oauth2-code-pkce-transaction-${expiredState}`)).toBeNull()
    expect(localStorage.getItem(`react-oauth2-code-pkce-transaction-${veryOldState}`)).toBeNull()
    
    // Recent transaction should still exist
    expect(localStorage.getItem(`react-oauth2-code-pkce-transaction-${recentState}`)).toBeTruthy()
  })

  test('should clean up expired transactions in sessionStorage', () => {
    const now = Date.now()
    const expiredState = 'expired-state'
    const recentState = 'recent-state'

    // Create expired transaction in sessionStorage
    const expiredTransaction = {
      codeVerifier: 'expired-verifier',
      createdAt: now - (16 * 60 * 1000),
      state: expiredState,
    }
    sessionStorage.setItem(`react-oauth2-code-pkce-transaction-${expiredState}`, 
      JSON.stringify(expiredTransaction))

    // Create recent transaction in sessionStorage
    const recentTransaction = {
      codeVerifier: 'recent-verifier',
      createdAt: now - (5 * 60 * 1000),
      state: recentState,
    }
    sessionStorage.setItem(`react-oauth2-code-pkce-transaction-${recentState}`, 
      JSON.stringify(recentTransaction))

    // Run cleanup with sessionStorage config
    const sessionConfig = createInternalConfig({ ...authConfig, storage: 'session' as const })
    cleanupExpiredTransactions(sessionConfig)

    // Expired transaction should be cleaned up
    expect(sessionStorage.getItem(`react-oauth2-code-pkce-transaction-${expiredState}`)).toBeNull()
    
    // Recent transaction should still exist
    expect(sessionStorage.getItem(`react-oauth2-code-pkce-transaction-${recentState}`)).toBeTruthy()
  })

  test('should handle corrupted transaction data during cleanup', () => {
    const validState = 'valid-state'
    const corruptedState = 'corrupted-state'
    const invalidJsonState = 'invalid-json-state'

    // Create valid transaction
    const validTransaction = {
      codeVerifier: 'valid-verifier',
      createdAt: Date.now() - (5 * 60 * 1000),
      state: validState,
    }
    localStorage.setItem(`react-oauth2-code-pkce-transaction-${validState}`, 
      JSON.stringify(validTransaction))

    // Create corrupted transaction (missing required fields)
    const corruptedTransaction = {
      codeVerifier: 'corrupted-verifier',
      // Missing createdAt and state
    }
    localStorage.setItem(`react-oauth2-code-pkce-transaction-${corruptedState}`, 
      JSON.stringify(corruptedTransaction))

    // Create invalid JSON transaction
    localStorage.setItem(`react-oauth2-code-pkce-transaction-${invalidJsonState}`, 
      'invalid-json-data')

    // Run cleanup
    const internalConfig = createInternalConfig(authConfig)
    cleanupExpiredTransactions(internalConfig)

    // Valid transaction should still exist
    expect(localStorage.getItem(`react-oauth2-code-pkce-transaction-${validState}`)).toBeTruthy()
    
    // Corrupted transactions should be cleaned up
    expect(localStorage.getItem(`react-oauth2-code-pkce-transaction-${corruptedState}`)).toBeNull()
    expect(localStorage.getItem(`react-oauth2-code-pkce-transaction-${invalidJsonState}`)).toBeNull()
  })

  test('should handle different storage key prefixes during cleanup', () => {
    const now = Date.now()
    const prefix1 = 'app1-'
    const prefix2 = 'app2-'
    const expiredState1 = 'expired-state-1'
    const expiredState2 = 'expired-state-2'
    const recentState = 'recent-state'

    // Create expired transaction with first prefix
    const expiredTransaction1 = {
      codeVerifier: 'expired-verifier-1',
      createdAt: now - (16 * 60 * 1000),
      state: expiredState1,
    }
    localStorage.setItem(`${prefix1}react-oauth2-code-pkce-transaction-${expiredState1}`, 
      JSON.stringify(expiredTransaction1))

    // Create expired transaction with second prefix
    const expiredTransaction2 = {
      codeVerifier: 'expired-verifier-2',
      createdAt: now - (16 * 60 * 1000),
      state: expiredState2,
    }
    localStorage.setItem(`${prefix2}react-oauth2-code-pkce-transaction-${expiredState2}`, 
      JSON.stringify(expiredTransaction2))

    // Create recent transaction with first prefix
    const recentTransaction = {
      codeVerifier: 'recent-verifier',
      createdAt: now - (5 * 60 * 1000),
      state: recentState,
    }
    localStorage.setItem(`${prefix1}react-oauth2-code-pkce-transaction-${recentState}`, 
      JSON.stringify(recentTransaction))

    // Run cleanup with first prefix
    const config1 = createInternalConfig({ ...authConfig, storageKeyPrefix: prefix1 })
    cleanupExpiredTransactions(config1)

    // Expired transaction with first prefix should be cleaned up
    expect(localStorage.getItem(`${prefix1}react-oauth2-code-pkce-transaction-${expiredState1}`)).toBeNull()
    
    // Recent transaction with first prefix should still exist
    expect(localStorage.getItem(`${prefix1}react-oauth2-code-pkce-transaction-${recentState}`)).toBeTruthy()

    // Expired transaction with second prefix should still exist (not cleaned up)
    expect(localStorage.getItem(`${prefix2}react-oauth2-code-pkce-transaction-${expiredState2}`)).toBeTruthy()
  })

  test('should not affect non-transaction keys during cleanup', () => {
    const now = Date.now()
    const expiredState = 'expired-state'
    const otherKey = 'other-key'
    const otherValue = 'other-value'

    // Create expired transaction
    const expiredTransaction = {
      codeVerifier: 'expired-verifier',
      createdAt: now - (16 * 60 * 1000),
      state: expiredState,
    }
    localStorage.setItem(`react-oauth2-code-pkce-transaction-${expiredState}`, 
      JSON.stringify(expiredTransaction))

    // Create non-transaction key
    localStorage.setItem(otherKey, otherValue)

    // Run cleanup
    const internalConfig = createInternalConfig(authConfig)
    cleanupExpiredTransactions(internalConfig)

    // Expired transaction should be cleaned up
    expect(localStorage.getItem(`react-oauth2-code-pkce-transaction-${expiredState}`)).toBeNull()
    
    // Non-transaction key should be unaffected
    expect(localStorage.getItem(otherKey)).toBe(otherValue)
  })

  test('should be called automatically during redirectToLogin', () => {
    const now = Date.now()
    const expiredState = 'expired-state'
    const newState = 'new-state'

    // Create expired transaction
    const expiredTransaction = {
      codeVerifier: 'expired-verifier',
      createdAt: now - (16 * 60 * 1000),
      state: expiredState,
    }
    localStorage.setItem(`react-oauth2-code-pkce-transaction-${expiredState}`, 
      JSON.stringify(expiredTransaction))

    // Start new flow (this should trigger cleanup)
    const config = { ...authConfig, state: newState }
    render(
      <AuthProvider authConfig={config}>
        <div>Test</div>
      </AuthProvider>
    )

    // Expired transaction should be cleaned up
    expect(localStorage.getItem(`react-oauth2-code-pkce-transaction-${expiredState}`)).toBeNull()
    
    // New transaction should be created
    expect(localStorage.getItem(`react-oauth2-code-pkce-transaction-${newState}`)).toBeTruthy()
  })
})