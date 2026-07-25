import { readFile } from 'node:fs/promises';
import { defineConfig, type Plugin } from 'vite';

const PROTECTED_RAW_QUERY = '?protected-raw';

function compactShader(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/.*$/gm, '')
    .split(/\r?\n/)
    .map((line) => line.trim().replace(/[ \t]+/g, ' '))
    .filter(Boolean)
    .join(' ');
}

function protectedShaderSource(): Plugin {
  return {
    name: 'open-tripper-protected-shader-source',
    enforce: 'pre',
    async load(id) {
      if (!id.endsWith(PROTECTED_RAW_QUERY)) {
        return null;
      }

      const filePath = id.slice(0, -PROTECTED_RAW_QUERY.length);
      const source = await readFile(filePath, 'utf8');
      return `export default ${JSON.stringify(compactShader(source))};`;
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [protectedShaderSource()],
  build: {
    minify: true,
    sourcemap: false,
  },
});
