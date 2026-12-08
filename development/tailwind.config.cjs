module.exports = {
  content: { relative: true, files: ['../*.html', '../pages/**/*.js', '../components/**/*.js'] },
  theme: {
    extend: {
      colors: {
        navy: { 950: '#0f1722', 900: '#16202c', 800: '#243142', 700: '#334155' },
        amber: { 400: '#4fa8e0', 500: '#1f74c0', 600: '#195f9e' },
        mist: '#f3f6f9',
        sky: { 50: '#f2f8fd', 100: '#e6f1fa', 200: '#cfe4f4' },
        md: { red: '#e41e2c', sky: '#55b0e3' }
      },
      fontFamily: { sans: ['Montserrat', 'system-ui', 'sans-serif'], display: ['Cinzel', 'Georgia', 'serif'] }
    }
  }
};
