// Talks to the Apps Script backend (or the in-browser mock when the server URL is "mock").
import type { Action, ApiRequests, ApiResponse } from '../../../shared/api';
import { mockCall } from './mock';

const URL_KEY = 'house.apiUrl';
const TOKEN_KEY = 'house.token';

export const apiUrl = {
  get: () => localStorage.getItem(URL_KEY) || import.meta.env.VITE_API_URL || '',
  set: (url: string) => localStorage.setItem(URL_KEY, url.trim()),
};

export const token = {
  get: () => localStorage.getItem(TOKEN_KEY) || '',
  set: (t: string) => localStorage.setItem(TOKEN_KEY, t),
  clear: () => localStorage.removeItem(TOKEN_KEY),
};

export class ApiFailure extends Error {
  constructor(
    message: string,
    public code: 'AUTH' | 'BAD_REQUEST' | 'SERVER' | 'NETWORK',
  ) {
    super(message);
  }
}

export async function call<A extends Action>(action: A, payload: ApiRequests[A]['req']): Promise<ApiRequests[A]['res']> {
  const url = apiUrl.get();
  if (!url) throw new ApiFailure('Server URL not set', 'BAD_REQUEST');
  let res: ApiResponse<ApiRequests[A]['res']>;
  if (url === 'mock') {
    res = (await mockCall(action, payload, token.get())) as ApiResponse<ApiRequests[A]['res']>;
  } else {
    let http: Response;
    try {
      // text/plain keeps this a "simple" request: Apps Script can't answer CORS preflights.
      http = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({ action, token: token.get(), payload }),
        redirect: 'follow',
      });
    } catch {
      throw new ApiFailure('No internet connection', 'NETWORK');
    }
    if (!http.ok) throw new ApiFailure(`Server error ${http.status}`, 'NETWORK');
    try {
      res = await http.json();
    } catch {
      throw new ApiFailure('Server sent an unreadable reply (is the web app deployed for "Anyone"?)', 'SERVER');
    }
  }
  if (!res.ok) throw new ApiFailure(res.error, res.code ?? 'SERVER');
  return res.data;
}
