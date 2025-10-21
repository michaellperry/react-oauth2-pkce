import { postWithXForm } from './httpUtils'
import { generateCodeChallenge, generateRandomString } from './pkceUtils'
import { calculatePopupPosition } from './popupUtils'
import type {
  TInternalConfig,
  TLoginMethod,
  TPrimitiveRecord,
  TTokenRequest,
  TTokenRequestForRefresh,
  TTokenRequestWithCodeAndVerifier,
  TTokenResponse,
} from './types'

const codeVerifierStorageKey = 'PKCE_code_verifier'
const stateStorageKey = 'ROCP_auth_state'
const transactionStorageKey = 'ROCP_auth_transaction'

// Transaction data structure for atomic storage
interface OAuthTransaction {
  codeVerifier: string
  nonce?: string
  createdAt: number
  state: string
}

// Cleanup expired transactions
export function cleanupExpiredTransactions(config: TInternalConfig): void {
  const storage = config.storage === 'session' ? sessionStorage : localStorage
  const expiryMs = 15 * 60 * 1000 // 15 minutes
  const now = Date.now()
  
  const transactionPrefix = `${config.storageKeyPrefix}${transactionStorageKey}-`
  
  Object.keys(storage)
    .filter(key => key.startsWith(transactionPrefix))
    .forEach(key => {
      try {
        const transactionData = storage.getItem(key)
        if (transactionData) {
          const transaction: OAuthTransaction = JSON.parse(transactionData)
          if (now - transaction.createdAt > expiryMs) {
            storage.removeItem(key)
            console.debug(`[react-oauth2-code-pkce] Cleaned up expired transaction for state=${transaction.state}`)
          }
        }
      } catch (error) {
        // Remove corrupted transaction data
        storage.removeItem(key)
        console.warn(`[react-oauth2-code-pkce] Removed corrupted transaction data: ${key}`)
      }
    })
}

export async function redirectToLogin(
  config: TInternalConfig,
  customState?: string,
  additionalParameters?: TPrimitiveRecord,
  method: TLoginMethod = 'redirect'
): Promise<void> {
  const storage = config.storage === 'session' ? sessionStorage : localStorage
  const navigationMethod = method === 'replace' ? 'replace' : 'assign'

  // Clean up expired transactions before starting new flow
  cleanupExpiredTransactions(config)

  // Create and store a random string in storage, used as the 'code_verifier'
  const codeVerifier = generateRandomString(96)
  
  // Generate state if not provided
  const state = customState ?? config.state ?? generateRandomString(32)
  
  // Create atomic transaction object
  const transaction: OAuthTransaction = {
    codeVerifier,
    createdAt: Date.now(),
    state,
  }

  // Store transaction with state-scoped key
  const transactionKey = `${config.storageKeyPrefix}${transactionStorageKey}-${state}`
  storage.setItem(transactionKey, JSON.stringify(transaction))

  // Hash and Base64URL encode the code_verifier, used as the 'code_challenge'
  return generateCodeChallenge(codeVerifier).then((codeChallenge) => {
    // Set query parameters and redirect user to OAuth2 authentication endpoint
    const params = new URLSearchParams({
      response_type: 'code',
      client_id: config.clientId,
      redirect_uri: config.redirectUri,
      code_challenge: codeChallenge,
      code_challenge_method: 'S256',
      ...config.extraAuthParameters,
      ...additionalParameters,
    })

    if (config.scope !== undefined && !params.has('scope')) {
      params.append('scope', config.scope)
    }

    // Always include state parameter
    params.append('state', state)

    const loginUrl = `${config.authorizationEndpoint}?${params.toString()}`

    // Call any preLogin function in authConfig
    if (config?.preLogin) config.preLogin()

    if (method === 'popup') {
      const { width, height, left, top } = calculatePopupPosition(600, 600)
      const handle: null | WindowProxy = window.open(
        loginUrl,
        'loginPopup',
        `width=${width},height=${height},top=${top},left=${left}`
      )
      if (handle) return
      console.warn('Popup blocked. Redirecting to login page. Disable popup blocker to use popup login.')
    }
    window.location[navigationMethod](loginUrl)
  })
}

// This is called a "type predicate". Which allow us to know which kind of response we got, in a type safe way.
function isTokenResponse(body: unknown | TTokenResponse): body is TTokenResponse {
  return (body as TTokenResponse).access_token !== undefined
}

function postTokenRequest(
  tokenEndpoint: string,
  tokenRequest: TTokenRequest,
  credentials: RequestCredentials
): Promise<TTokenResponse> {
  return postWithXForm({ url: tokenEndpoint, request: tokenRequest, credentials: credentials }).then((response) => {
    return response.json().then((body: TTokenResponse | unknown): TTokenResponse => {
      if (isTokenResponse(body)) {
        return body
      }
      throw Error(JSON.stringify(body))
    })
  })
}

export const fetchTokens = (config: TInternalConfig): Promise<TTokenResponse> => {
  const storage = config.storage === 'session' ? sessionStorage : localStorage
  /*
    The browser has been redirected from the authentication endpoint with
    a 'code' url parameter.
    This code will now be exchanged for Access- and Refresh Tokens.
  */
  const urlParams = new URLSearchParams(window.location.search)
  const authCode = urlParams.get('code')
  const state = urlParams.get('state')

  if (!authCode) {
    throw Error("Parameter 'code' not found in URL. \nHas authentication taken place?")
  }
  if (!state) {
    throw Error("Parameter 'state' not found in URL. \nHas authentication taken place?")
  }

  // Retrieve transaction data using state-scoped key
  const transactionKey = `${config.storageKeyPrefix}${transactionStorageKey}-${state}`
  const transactionData = storage.getItem(transactionKey)
  
  if (!transactionData) {
    console.warn(`[react-oauth2-code-pkce] No transaction found for state=${state}. Available keys:`, 
      Object.keys(storage).filter(k => k.includes(transactionStorageKey)))
    throw Error("Can't get tokens without the CodeVerifier. \nHas authentication taken place?")
  }

  let transaction: OAuthTransaction
  try {
    transaction = JSON.parse(transactionData)
  } catch (error) {
    console.error(`[react-oauth2-code-pkce] Failed to parse transaction data for state=${state}:`, error)
    throw Error("Invalid transaction data found in storage")
  }

  const { codeVerifier } = transaction

  if (!codeVerifier) {
    console.warn(`[react-oauth2-code-pkce] No code verifier found in transaction for state=${state}`)
    throw Error("Can't get tokens without the CodeVerifier. \nHas authentication taken place?")
  }

  // Clean up the transaction data after successful retrieval
  storage.removeItem(transactionKey)

  const tokenRequest: TTokenRequestWithCodeAndVerifier = {
    grant_type: 'authorization_code',
    code: authCode,
    client_id: config.clientId,
    redirect_uri: config.redirectUri,
    code_verifier: codeVerifier,
    ...config.extraTokenParameters,
    // TODO: Remove in 2.0
    ...config.extraAuthParams,
  }
  return postTokenRequest(config.tokenEndpoint, tokenRequest, config.tokenRequestCredentials)
}

export const fetchWithRefreshToken = (props: {
  config: TInternalConfig
  refreshToken: string
}): Promise<TTokenResponse> => {
  const { config, refreshToken } = props
  const refreshRequest: TTokenRequestForRefresh = {
    grant_type: 'refresh_token',
    refresh_token: refreshToken,
    client_id: config.clientId,
    redirect_uri: config.redirectUri,
    ...config.extraTokenParameters,
  }
  if (config.refreshWithScope) refreshRequest.scope = config.scope
  return postTokenRequest(config.tokenEndpoint, refreshRequest, config.tokenRequestCredentials)
}

export function redirectToLogout(
  config: TInternalConfig,
  token: string,
  refresh_token?: string,
  idToken?: string,
  state?: string,
  logoutHint?: string,
  additionalParameters?: TPrimitiveRecord
) {
  const params = new URLSearchParams({
    token: refresh_token || token,
    token_type_hint: refresh_token ? 'refresh_token' : 'access_token',
    client_id: config.clientId,
    post_logout_redirect_uri: config.logoutRedirect ?? config.redirectUri,
    ui_locales: window.navigator.languages.join(' '),
    ...config.extraLogoutParameters,
    ...additionalParameters,
  })
  if (idToken) params.append('id_token_hint', idToken)
  if (state) params.append('state', state)
  if (logoutHint) params.append('logout_hint', logoutHint)
  window.location.assign(`${config.logoutEndpoint}?${params.toString()}`)
}

export function validateState(urlParams: URLSearchParams, storageType: TInternalConfig['storage']) {
  const storage = storageType === 'session' ? sessionStorage : localStorage
  const receivedState = urlParams.get('state')
  
  if (!receivedState) {
    throw new Error('No state parameter received from authentication server')
  }

  // Check if transaction exists for this state
  const transactionKey = `react-oauth2-code-pkce-transaction-${receivedState}`
  const transactionData = storage.getItem(transactionKey)
  
  if (!transactionData) {
    console.warn(`[react-oauth2-code-pkce] No transaction found for state=${receivedState}. Available keys:`, 
      Object.keys(storage).filter(k => k.includes('transaction')))
    throw new Error(
      '"state" value received from authentication server does not match any stored transaction. Possible cross-site request forgery or expired session'
    )
  }

  // Verify the transaction contains the expected state
  try {
    const transaction: OAuthTransaction = JSON.parse(transactionData)
    if (transaction.state !== receivedState) {
      throw new Error(
        '"state" value in transaction does not match received state. Possible data corruption'
      )
    }
  } catch (error) {
    console.error(`[react-oauth2-code-pkce] Failed to parse transaction data for state=${receivedState}:`, error)
    throw new Error('Invalid transaction data found in storage')
  }
}
