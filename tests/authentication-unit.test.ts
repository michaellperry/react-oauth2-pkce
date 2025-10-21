import { cleanupExpiredTransactions, redirectToLogin, fetchTokens } from '../src/authentication'
import { createInternalConfig } from '../src/authConfig'
import { generateRandomString } from '../src/pkceUtils'

// Mock fetch for token requests
// @ts-ignore
global.fetch = jest.fn(() =>
  Promise.resolve({
    ok: true,
    json: () =>
      Promise.resolve({
        scope: 'value',
        refresh_token: '1234',
        token_type: 'dummy',
        access_token: 'test-token',
      }),
  })
)

// Mock window.location
Object.defineProperty(window, 'location', {
  value: {
    search: '',
    assign: jest.fn(),
    replace: jest.fn(),
  },
  writable: true,
})

// Mock window.location methods
window.location.assign = jest.fn()
window.location.replace = jest.fn()

// Mock window.crypto
Object.defineProperty(window, 'crypto', {
  value: {
    getRandomValues: jest.fn((arr) => {
      for (let i = 0; i < arr.length; i++) {
        arr[i] = Math.floor(Math.random() * 256)
      }
      return arr
    }),
    subtle: {
      digest: jest.fn(() => Promise.resolve(new ArrayBuffer(32))),
    },
  },
})

describe('Authentication Unit Tests', () => {
  beforeEach(() => {
    // Clear all storage before each test
    localStorage.clear()
    sessionStorage.clear()
    // Reset mocks
    ;(global.fetch as jest.Mock).mockClear()
    ;(window.location.assign as jest.Mock).mockClear()
    ;(window.location.replace as jest.Mock).mockClear()
    // Reset window.location.search
    window.location.search = ''
  })

  describe('State-scoped PKCE storage', () => {
    test('should store transaction with state-scoped key', async () => {
      const config = createInternalConfig({
        clientId: 'test-client',
        authorizationEndpoint: 'https://auth.example.com',
        tokenEndpoint: 'https://token.example.com',
        redirectUri: 'https://app.example.com/callback',
        state: 'test-state',
        storage: 'local',
        storageKeyPrefix: 'test-',
      })

      await redirectToLogin(config)

      // Check that transaction is stored with state-scoped key
      const transactionKey = 'test-react-oauth2-code-pkce-transaction-test-state'
      const transactionData = localStorage.getItem(transactionKey)
      
      expect(transactionData).toBeTruthy()
      
      const transaction = JSON.parse(transactionData!)
      expect(transaction.state).toBe('test-state')
      expect(transaction.codeVerifier).toBeTruthy()
      expect(transaction.createdAt).toBeTruthy()
    })

    test('should generate unique state when not provided', async () => {
      const config = createInternalConfig({
        clientId: 'test-client',
        authorizationEndpoint: 'https://auth.example.com',
        tokenEndpoint: 'https://token.example.com',
        redirectUri: 'https://app.example.com/callback',
        storage: 'local',
        storageKeyPrefix: 'test-',
      })

      await redirectToLogin(config)

      // Check that a transaction was created with a generated state
      const transactionKeys = Object.keys(localStorage).filter(key => 
        key.startsWith('test-react-oauth2-code-pkce-transaction-')
      )
      expect(transactionKeys).toHaveLength(1)
      
      const transaction = JSON.parse(localStorage.getItem(transactionKeys[0])!)
      expect(transaction.state).toBeTruthy()
      expect(transaction.state).toMatch(/^[A-Za-z0-9]{32}$/) // 32 character random string
    })

    test('should handle multiple concurrent flows with different states', async () => {
      const state1 = 'state-1'
      const state2 = 'state-2'

      const config1 = createInternalConfig({
        clientId: 'test-client',
        authorizationEndpoint: 'https://auth.example.com',
        tokenEndpoint: 'https://token.example.com',
        redirectUri: 'https://app.example.com/callback',
        state: state1,
        storage: 'local',
        storageKeyPrefix: 'test-',
      })

      const config2 = createInternalConfig({
        clientId: 'test-client',
        authorizationEndpoint: 'https://auth.example.com',
        tokenEndpoint: 'https://token.example.com',
        redirectUri: 'https://app.example.com/callback',
        state: state2,
        storage: 'local',
        storageKeyPrefix: 'test-',
      })

      // Start both flows
      await redirectToLogin(config1)
      await redirectToLogin(config2)

      // Check that both transactions are stored separately
      const transaction1Key = 'test-react-oauth2-code-pkce-transaction-state-1'
      const transaction2Key = 'test-react-oauth2-code-pkce-transaction-state-2'

      expect(localStorage.getItem(transaction1Key)).toBeTruthy()
      expect(localStorage.getItem(transaction2Key)).toBeTruthy()

      // Verify they contain different data
      const transaction1 = JSON.parse(localStorage.getItem(transaction1Key)!)
      const transaction2 = JSON.parse(localStorage.getItem(transaction2Key)!)

      expect(transaction1.state).toBe(state1)
      expect(transaction2.state).toBe(state2)
      expect(transaction1.codeVerifier).not.toBe(transaction2.codeVerifier)
    })

    test('should retrieve correct code verifier for token exchange', async () => {
      const state = 'test-state'
      const code = 'test-code'

      const config = createInternalConfig({
        clientId: 'test-client',
        authorizationEndpoint: 'https://auth.example.com',
        tokenEndpoint: 'https://token.example.com',
        redirectUri: 'https://app.example.com/callback',
        state,
        storage: 'local',
        storageKeyPrefix: 'test-',
      })

      // Start flow
      await redirectToLogin(config)

      // Simulate callback
      window.location.search = `?code=${code}&state=${state}`

      // Exchange code for tokens
      await fetchTokens(config)

      // Verify fetch was called with correct parameters
      expect(global.fetch).toHaveBeenCalledWith('https://token.example.com', expect.objectContaining({
        method: 'POST',
        body: expect.stringContaining(`code=${code}`),
      }))

      // Verify transaction was cleaned up
      const transactionKey = 'test-react-oauth2-code-pkce-transaction-test-state'
      expect(localStorage.getItem(transactionKey)).toBeNull()
    })

    test('should handle out-of-order callbacks correctly', async () => {
      const state1 = 'state-1'
      const state2 = 'state-2'
      const code1 = 'code-1'
      const code2 = 'code-2'

      const config1 = createInternalConfig({
        clientId: 'test-client',
        authorizationEndpoint: 'https://auth.example.com',
        tokenEndpoint: 'https://token.example.com',
        redirectUri: 'https://app.example.com/callback',
        state: state1,
        storage: 'local',
        storageKeyPrefix: 'test-',
      })

      const config2 = createInternalConfig({
        clientId: 'test-client',
        authorizationEndpoint: 'https://auth.example.com',
        tokenEndpoint: 'https://token.example.com',
        redirectUri: 'https://app.example.com/callback',
        state: state2,
        storage: 'local',
        storageKeyPrefix: 'test-',
      })

      // Start both flows
      await redirectToLogin(config1)
      await redirectToLogin(config2)

      // Simulate second flow callback first (out of order)
      window.location.search = `?code=${code2}&state=${state2}`
      await fetchTokens(config2)

      // Verify second transaction is cleaned up
      const transaction2Key = 'test-react-oauth2-code-pkce-transaction-state-2'
      expect(localStorage.getItem(transaction2Key)).toBeNull()

      // First transaction should still exist
      const transaction1Key = 'test-react-oauth2-code-pkce-transaction-state-1'
      expect(localStorage.getItem(transaction1Key)).toBeTruthy()

      // Simulate first flow callback
      window.location.search = `?code=${code1}&state=${state1}`
      await fetchTokens(config1)

      // Verify first transaction is also cleaned up
      expect(localStorage.getItem(transaction1Key)).toBeNull()
    })
  })

  describe('Expired transaction cleanup', () => {
    test('should clean up expired transactions', () => {
      const now = Date.now()
      const expiredState = 'expired-state'
      const recentState = 'recent-state'

      // Create expired transaction (16 minutes ago)
      const expiredTransaction = {
        codeVerifier: 'expired-verifier',
        createdAt: now - (16 * 60 * 1000),
        state: expiredState,
      }
      localStorage.setItem(`test-react-oauth2-code-pkce-transaction-${expiredState}`, 
        JSON.stringify(expiredTransaction))

      // Create recent transaction (5 minutes ago)
      const recentTransaction = {
        codeVerifier: 'recent-verifier',
        createdAt: now - (5 * 60 * 1000),
        state: recentState,
      }
      localStorage.setItem(`test-react-oauth2-code-pkce-transaction-${recentState}`, 
        JSON.stringify(recentTransaction))

      // Run cleanup
      const config = createInternalConfig({
        clientId: 'test-client',
        authorizationEndpoint: 'https://auth.example.com',
        tokenEndpoint: 'https://token.example.com',
        redirectUri: 'https://app.example.com/callback',
        storage: 'local',
        storageKeyPrefix: 'test-',
      })
      cleanupExpiredTransactions(config)

      // Expired transaction should be cleaned up
      expect(localStorage.getItem(`test-react-oauth2-code-pkce-transaction-${expiredState}`)).toBeNull()
      
      // Recent transaction should still exist
      expect(localStorage.getItem(`test-react-oauth2-code-pkce-transaction-${recentState}`)).toBeTruthy()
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
      sessionStorage.setItem(`test-react-oauth2-code-pkce-transaction-${expiredState}`, 
        JSON.stringify(expiredTransaction))

      // Create recent transaction in sessionStorage
      const recentTransaction = {
        codeVerifier: 'recent-verifier',
        createdAt: now - (5 * 60 * 1000),
        state: recentState,
      }
      sessionStorage.setItem(`test-react-oauth2-code-pkce-transaction-${recentState}`, 
        JSON.stringify(recentTransaction))

      // Run cleanup with sessionStorage config
      const config = createInternalConfig({
        clientId: 'test-client',
        authorizationEndpoint: 'https://auth.example.com',
        tokenEndpoint: 'https://token.example.com',
        redirectUri: 'https://app.example.com/callback',
        storage: 'session',
        storageKeyPrefix: 'test-',
      })
      cleanupExpiredTransactions(config)

      // Expired transaction should be cleaned up
      expect(sessionStorage.getItem(`test-react-oauth2-code-pkce-transaction-${expiredState}`)).toBeNull()
      
      // Recent transaction should still exist
      expect(sessionStorage.getItem(`test-react-oauth2-code-pkce-transaction-${recentState}`)).toBeTruthy()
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
      localStorage.setItem(`test-react-oauth2-code-pkce-transaction-${validState}`, 
        JSON.stringify(validTransaction))

      // Create corrupted transaction (missing required fields)
      const corruptedTransaction = {
        codeVerifier: 'corrupted-verifier',
        // Missing createdAt and state
      }
      localStorage.setItem(`test-react-oauth2-code-pkce-transaction-${corruptedState}`, 
        JSON.stringify(corruptedTransaction))

      // Create invalid JSON transaction
      localStorage.setItem(`test-react-oauth2-code-pkce-transaction-${invalidJsonState}`, 
        'invalid-json-data')

      // Run cleanup
      const config = createInternalConfig({
        clientId: 'test-client',
        authorizationEndpoint: 'https://auth.example.com',
        tokenEndpoint: 'https://token.example.com',
        redirectUri: 'https://app.example.com/callback',
        storage: 'local',
        storageKeyPrefix: 'test-',
      })
      cleanupExpiredTransactions(config)

      // Valid transaction should still exist
      expect(localStorage.getItem(`test-react-oauth2-code-pkce-transaction-${validState}`)).toBeTruthy()
      
      // Corrupted transactions should be cleaned up
      expect(localStorage.getItem(`test-react-oauth2-code-pkce-transaction-${corruptedState}`)).toBeNull()
      expect(localStorage.getItem(`test-react-oauth2-code-pkce-transaction-${invalidJsonState}`)).toBeNull()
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
      const config1 = createInternalConfig({
        clientId: 'test-client',
        authorizationEndpoint: 'https://auth.example.com',
        tokenEndpoint: 'https://token.example.com',
        redirectUri: 'https://app.example.com/callback',
        storage: 'local',
        storageKeyPrefix: prefix1,
      })
      cleanupExpiredTransactions(config1)

      // Expired transaction with first prefix should be cleaned up
      expect(localStorage.getItem(`${prefix1}react-oauth2-code-pkce-transaction-${expiredState1}`)).toBeNull()
      
      // Recent transaction with first prefix should still exist
      expect(localStorage.getItem(`${prefix1}react-oauth2-code-pkce-transaction-${recentState}`)).toBeTruthy()

      // Expired transaction with second prefix should still exist (not cleaned up)
      expect(localStorage.getItem(`${prefix2}react-oauth2-code-pkce-transaction-${expiredState2}`)).toBeTruthy()
    })
  })

  describe('Cross-tab isolation', () => {
    test('should isolate flows between localStorage and sessionStorage', async () => {
      const state1 = 'state-1'
      const state2 = 'state-2'

      const config1 = createInternalConfig({
        clientId: 'test-client',
        authorizationEndpoint: 'https://auth.example.com',
        tokenEndpoint: 'https://token.example.com',
        redirectUri: 'https://app.example.com/callback',
        state: state1,
        storage: 'local',
        storageKeyPrefix: 'test-',
      })

      const config2 = createInternalConfig({
        clientId: 'test-client',
        authorizationEndpoint: 'https://auth.example.com',
        tokenEndpoint: 'https://token.example.com',
        redirectUri: 'https://app.example.com/callback',
        state: state2,
        storage: 'session',
        storageKeyPrefix: 'test-',
      })

      // Start both flows
      await redirectToLogin(config1)
      await redirectToLogin(config2)

      // Check that transactions are stored in different storage types
      const localTransactionKey = 'test-react-oauth2-code-pkce-transaction-state-1'
      const sessionTransactionKey = 'test-react-oauth2-code-pkce-transaction-state-2'

      expect(localStorage.getItem(localTransactionKey)).toBeTruthy()
      expect(sessionStorage.getItem(sessionTransactionKey)).toBeTruthy()
      expect(localStorage.getItem(sessionTransactionKey)).toBeNull()
      expect(sessionStorage.getItem(localTransactionKey)).toBeNull()
    })

    test('should handle same state in different storage types', async () => {
      const state = 'same-state'

      const config1 = createInternalConfig({
        clientId: 'test-client',
        authorizationEndpoint: 'https://auth.example.com',
        tokenEndpoint: 'https://token.example.com',
        redirectUri: 'https://app.example.com/callback',
        state,
        storage: 'local',
        storageKeyPrefix: 'test-',
      })

      const config2 = createInternalConfig({
        clientId: 'test-client',
        authorizationEndpoint: 'https://auth.example.com',
        tokenEndpoint: 'https://token.example.com',
        redirectUri: 'https://app.example.com/callback',
        state,
        storage: 'session',
        storageKeyPrefix: 'test-',
      })

      // Start both flows
      await redirectToLogin(config1)
      await redirectToLogin(config2)

      // Both should exist in their respective storage types
      const localTransactionKey = 'test-react-oauth2-code-pkce-transaction-same-state'
      const sessionTransactionKey = 'test-react-oauth2-code-pkce-transaction-same-state'

      expect(localStorage.getItem(localTransactionKey)).toBeTruthy()
      expect(sessionStorage.getItem(sessionTransactionKey)).toBeTruthy()

      // They should contain different code verifiers
      const localTransaction = JSON.parse(localStorage.getItem(localTransactionKey)!)
      const sessionTransaction = JSON.parse(sessionStorage.getItem(sessionTransactionKey)!)

      expect(localTransaction.codeVerifier).not.toBe(sessionTransaction.codeVerifier)
    })
  })
})