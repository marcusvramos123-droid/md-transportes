const browserNames = [
  'AbortController', 'AbortSignal', 'AudioContext', 'Blob', 'FormData', 'CSS', 'Image', 'IntersectionObserver',
  'Notification', 'PushManager', 'TextEncoder', 'TextDecoder', 'URL', 'URLSearchParams', 'alert', 'atob',
  'caches', 'clearInterval', 'clearTimeout', 'confirm', 'console', 'crypto', 'document', 'fetch',
  'getComputedStyle', 'globalThis', 'history', 'indexedDB', 'location', 'localStorage', 'matchMedia', 'navigator',
  'performance', 'prompt', 'requestAnimationFrame', 'self', 'setInterval', 'setTimeout', 'window'
];
const globals = Object.fromEntries(browserNames.map(name => [name, 'readonly']));

export default [{
  files: ['*.js', 'pages/**/*.js', 'components/**/*.js', 'services/**/*.js', 'utils/**/*.js'],
  languageOptions: { ecmaVersion: 'latest', globals },
  rules: {
    'no-undef': 'error',
    'no-unreachable': 'error',
    'no-dupe-args': 'error',
    'no-dupe-keys': 'error',
    'no-import-assign': 'error',
    'no-constant-binary-expression': 'error',
    'no-unused-vars': ['error', { args: 'none', caughtErrors: 'none' }]
  }
}];
