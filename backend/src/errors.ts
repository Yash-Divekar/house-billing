export type ErrorCode = 'AUTH' | 'BAD_REQUEST' | 'SERVER';

export class ApiError extends Error {
  code: ErrorCode;
  constructor(code: ErrorCode, message: string) {
    super(message);
    this.code = code;
  }
}

export const props = () => PropertiesService.getScriptProperties();

export function requireProp(key: string): string {
  const value = props().getProperty(key);
  if (!value) throw new ApiError('SERVER', `${key} is not set. Run setup() in the Apps Script editor.`);
  return value;
}
