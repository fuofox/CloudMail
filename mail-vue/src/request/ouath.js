import http from '@/axios/index.js';

export function oauthGoogleLogin(code, redirectUri, codeVerifier, nonce) {
    return http.post('/oauth/google/login',{code, redirectUri, codeVerifier, nonce})
}

export function oauthBindUser(form) {
    return http.put('/oauth/bindUser', form)
}
