import http from '@/axios/index.js';

export function oauthGoogleLogin(code, redirectUri, codeVerifier, nonce) {
    return http.post('/oauth/google/login',{code, redirectUri, codeVerifier, nonce})
}

export function oauthGoogleBind(code, redirectUri, codeVerifier, nonce) {
    return http.post('/oauth/google/bind',{code, redirectUri, codeVerifier, nonce})
}

export function oauthGoogleUnbind() {
    return http.delete('/oauth/google/bind')
}

export function oauthGoogleAdminUnbind(userId) {
    return http.delete('/oauth/google/bind/' + userId)
}
